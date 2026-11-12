import { describe, expect, it } from "vitest";
import {
    BATTERY_FPS,
    MAINS_FPS,
    type DrawInputs,
    type DrawState,
    cameraPoseChanged,
    frameCapFps,
    frameCapped,
    isAnimating,
    SHADOW_REFRESH_MS,
    createDrawState,
    createShadowState,
    refreshShadows,
    shadowsNeedUpdate,
    displayIntervalMs,
    nextFrameWait,
    noteFrame,
    noteRefresh,
    refreshesPerFrame,
    wake,
} from "../drawPolicy";

/** Counts `n` refreshes of a display at `hz`, so the state knows its rate. */
function measure(s: DrawState, hz: number, n = 12, from = 0): number {
    let t = from;
    for (let i = 0; i <= n; i++) {
        noteRefresh(s, t);
        t += 1000 / hz;
    }
    return t;
}

const playing = { moving: true, onBattery: false };
const onBattery = { moving: true, onBattery: true };

describe("refreshesPerFrame", () => {
    const every = (fps: number, hz: number) =>
        refreshesPerFrame(fps, 1000 / hz);

    it("draws every refresh on 60 and 75 Hz displays on mains, never halving", () => {
        expect(every(MAINS_FPS, 60)).toBe(1);
        expect(every(MAINS_FPS, 75)).toBe(1);
    });

    it("draws every second refresh on 120 and 144 Hz displays on mains", () => {
        expect(every(MAINS_FPS, 120)).toBe(2);
        expect(every(MAINS_FPS, 144)).toBe(2);
    });

    it("follows the same rule on battery", () => {
        expect(every(BATTERY_FPS, 60)).toBe(2);
        expect(every(BATTERY_FPS, 120)).toBe(4);
        expect(every(BATTERY_FPS, 144)).toBe(5);
        expect([2, 3]).toContain(every(BATTERY_FPS, 75));
    });

    it("draws every refresh on a display slower than the cap, or of unknown rate", () => {
        expect(every(MAINS_FPS, 30)).toBe(1);
        expect(refreshesPerFrame(MAINS_FPS, null)).toBe(1);
        expect(refreshesPerFrame(MAINS_FPS, 0)).toBe(1);
    });

    it("keeps the current choice until the display clearly changes", () => {
        // 75 Hz on battery sits halfway between 2 and 3
        expect(refreshesPerFrame(BATTERY_FPS, 1000 / 75, 2)).toBe(2);
        expect(refreshesPerFrame(BATTERY_FPS, 1000 / 75, 3)).toBe(3);
        // the window moved from a 120 Hz display to a 60 Hz one
        expect(refreshesPerFrame(MAINS_FPS, 1000 / 60, 2)).toBe(1);
    });
});

describe("displayIntervalMs", () => {
    it("is unknown until a few refreshes have been counted", () => {
        const s = createDrawState();
        expect(displayIntervalMs(s)).toBeNull();
        noteRefresh(s, 0);
        noteRefresh(s, 8);
        expect(displayIntervalMs(s)).toBeNull();
        measure(s, 120);
        expect(displayIntervalMs(s)).toBeCloseTo(1000 / 120, 6);
    });

    it("ignores dropped refreshes and the gap while the window was hidden", () => {
        const s = createDrawState();
        let t = measure(s, 120);
        t += 3000; // hidden
        noteRefresh(s, t);
        noteRefresh(s, t + 2000 / 120); // one refresh dropped
        noteRefresh(s, t + 3000 / 120);
        expect(displayIntervalMs(s)).toBeCloseTo(1000 / 120, 6);
    });

    it("follows the window to a display with another rate", () => {
        const s = createDrawState();
        const t = measure(s, 120);
        measure(s, 60, 12, t);
        expect(displayIntervalMs(s)).toBeCloseTo(1000 / 60, 6);
    });
});

describe("nextFrameWait", () => {
    it("draws on the next refresh while the display's rate is unknown", () => {
        const s = createDrawState();
        expect(nextFrameWait(s, 1000, playing)).toBe(0);
        expect(nextFrameWait(s, 1000, onBattery)).toBe(0);
    });

    it("skips no refreshes during playback on 60 and 75 Hz displays", () => {
        for (const hz of [60, 75]) {
            const s = createDrawState();
            measure(s, hz);
            expect(nextFrameWait(s, 1000, playing)).toBe(0);
        }
    });

    it("skips one refresh during playback on 120 and 144 Hz displays", () => {
        for (const hz of [120, 144]) {
            const s = createDrawState();
            measure(s, hz);
            expect(nextFrameWait(s, 1000, playing)).toBe(1);
        }
    });

    it("draws every display frame while the camera moves on mains power", () => {
        const s = createDrawState();
        measure(s, 120);
        expect(nextFrameWait(s, 1000, { ...playing, cameraMoving: true })).toBe(
            0,
        );
    });

    it("keeps the battery cap while the camera moves", () => {
        const s = createDrawState();
        measure(s, 120);
        expect(
            nextFrameWait(s, 1000, {
                moving: false,
                onBattery: true,
                cameraMoving: true,
            }),
        ).toBe(3);
    });

    it("sleeps once nothing moves and the wake window has passed", () => {
        const s = createDrawState();
        wake(s, 0, 500);
        expect(nextFrameWait(s, 400, { moving: false, onBattery: false })).toBe(
            0,
        );
        expect(
            nextFrameWait(s, 600, { moving: false, onBattery: false }),
        ).toBeNull();
    });

    it("names the cap as on only on battery", () => {
        expect(frameCapped(true)).toBe(true);
        expect(frameCapped(false)).toBe(false);
    });

    it("keeps the longest wake window", () => {
        const s = createDrawState();
        wake(s, 0, 3000);
        wake(s, 100, 200);
        expect(
            nextFrameWait(s, 2000, { moving: false, onBattery: false }),
        ).toBe(0);
    });
});

/**
 * Plays for `refreshes` display refreshes the way `DrawWhenNeeded` does and
 * returns the refresh each frame was drawn in. `frameFirst` is whether the
 * frame or the refresh counter runs first within a refresh; `wakeAt` are
 * refreshes in which something asks for a frame directly.
 */
function play(
    hz: number,
    inputs: DrawInputs,
    refreshes: number,
    { frameFirst = true, wakeAt = [] as number[] } = {},
): number[] {
    const s = createDrawState();
    const start = measure(s, hz);
    let framePending = true;
    let counting = false;
    const drawn: number[] = [];
    const runFrame = (k: number, ts: number) => {
        framePending = false;
        drawn.push(k);
        noteFrame(s, ts);
        const wait = nextFrameWait(s, ts + 1, inputs);
        if (wait === 0) framePending = true;
        if (wait !== null) counting = true;
    };
    const runCount = (ts: number) => {
        const action = noteRefresh(s, ts);
        if (action === "draw") framePending = true;
        counting = action !== "stop";
    };
    for (let k = 0; k < refreshes; k++) {
        const ts = start + (k * 1000) / hz;
        // only what was asked for before this refresh runs in it
        const frame = framePending;
        const count = counting;
        if (frame && frameFirst) runFrame(k, ts);
        if (count) runCount(ts);
        if (frame && !frameFirst) runFrame(k, ts);
        if (wakeAt.includes(k)) framePending = true;
    }
    return drawn;
}

const gaps = (drawn: number[]) =>
    [...new Set(drawn.slice(1).map((k, i) => k - drawn[i]))].sort();

describe("frame cadence", () => {
    it.each([
        [60, 1],
        [75, 1],
        [120, 2],
        [144, 2],
    ])(
        "playback on a %i Hz display draws every %i refresh(es), evenly",
        (hz, every) => {
            for (const frameFirst of [true, false])
                expect(gaps(play(hz, playing, 200, { frameFirst }))).toEqual([
                    every,
                ]);
        },
    );

    it.each([
        [60, 2],
        [120, 4],
        [144, 5],
    ])(
        "on battery a %i Hz display draws every %i refreshes, evenly",
        (hz, every) => {
            for (const frameFirst of [true, false])
                expect(gaps(play(hz, onBattery, 200, { frameFirst }))).toEqual([
                    every,
                ]);
        },
    );

    it("a wake draws early, and the cap counts on from that frame with no extra one", () => {
        for (const frameFirst of [true, false]) {
            // battery on 120 Hz draws refreshes 0, 4, 8; something wakes it in 9
            const drawn = play(120, onBattery, 30, { frameFirst, wakeAt: [9] });
            expect(drawn.slice(0, 6)).toEqual([0, 4, 8, 10, 14, 18]);
        }
    });

    it("stops counting refreshes soon after the last frame", () => {
        const s = createDrawState();
        const t = measure(s, 60);
        noteFrame(s, t);
        expect(
            nextFrameWait(s, t, { moving: false, onBattery: false }),
        ).toBeNull();
        expect(noteRefresh(s, t)).toBe("count");
        expect(noteRefresh(s, t + 17)).toBe("count");
        expect(noteRefresh(s, t + 34)).toBe("stop");
    });
});

describe("frameCapFps", () => {
    it("is 30 on battery, 60 on mains, and uncapped for a moving camera on mains", () => {
        expect(frameCapFps({ moving: true, onBattery: true })).toBe(
            BATTERY_FPS,
        );
        expect(
            frameCapFps({ moving: true, onBattery: true, cameraMoving: true }),
        ).toBe(BATTERY_FPS);
        expect(frameCapFps({ moving: true, onBattery: false })).toBe(MAINS_FPS);
        expect(
            frameCapFps({
                moving: false,
                onBattery: false,
                cameraMoving: true,
            }),
        ).toBeNull();
    });
});

describe("isAnimating", () => {
    const still = { moving: false, onBattery: false };

    it("is false for a paused show, a still camera and no wake window", () => {
        expect(isAnimating(createDrawState(), 5000, still)).toBe(false);
    });

    it("is true while playing, while the camera moves, or inside a wake window", () => {
        const s = createDrawState();
        expect(isAnimating(s, 0, { ...still, moving: true })).toBe(true);
        expect(isAnimating(s, 0, { ...still, cameraMoving: true })).toBe(true);
        wake(s, 0, 600);
        expect(isAnimating(s, 599, still)).toBe(true);
        expect(isAnimating(s, 600, still)).toBe(false);
    });
});

describe("cameraPoseChanged", () => {
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const projection = Array.from({ length: 16 }, (_, i) => i * 0.5);

    it("reports the first pose as a change, then only real changes", () => {
        const last: number[] = [];
        expect(cameraPoseChanged(last, identity, projection)).toBe(true);
        expect(cameraPoseChanged(last, identity, projection)).toBe(false);
    });

    it("sees a move and a zoom", () => {
        const last: number[] = [];
        cameraPoseChanged(last, identity, projection);
        const moved = [...identity];
        moved[12] = 0.001;
        expect(cameraPoseChanged(last, moved, projection)).toBe(true);
        expect(cameraPoseChanged(last, moved, projection)).toBe(false);
        const zoomed = [...projection];
        zoomed[5] = 3.1;
        expect(cameraPoseChanged(last, moved, zoomed)).toBe(true);
        expect(cameraPoseChanged(last, moved, zoomed)).toBe(false);
    });
});

describe("shadow refresh", () => {
    it("redraws shadows only inside the window after a change", () => {
        const s = createShadowState();
        expect(shadowsNeedUpdate(s, 0)).toBe(false);
        refreshShadows(s, 1000, SHADOW_REFRESH_MS);
        expect(shadowsNeedUpdate(s, 1001)).toBe(true);
        expect(shadowsNeedUpdate(s, 1000 + SHADOW_REFRESH_MS + 1)).toBe(false);
    });
});
