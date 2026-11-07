import { describe, expect, it } from "vitest";
import {
    BATTERY_FPS,
    FRAME_SLACK_MS,
    MAINS_FPS,
    cameraPoseChanged,
    frameCapFps,
    frameCapped,
    isAnimating,
    SHADOW_REFRESH_MS,
    createDrawState,
    createShadowState,
    refreshShadows,
    shadowsNeedUpdate,
    nextFrameDelay,
    noteFrame,
    wake,
} from "../drawPolicy";

describe("nextFrameDelay", () => {
    it("draws the first frame of a move at once", () => {
        const s = createDrawState();
        expect(
            nextFrameDelay(s, 1000, { moving: true, onBattery: false }),
        ).toBe(0);
    });

    it("holds playback to 60 fps on mains power, so a 120 Hz display draws half the frames", () => {
        const s = createDrawState();
        noteFrame(s, 1000);
        const d = nextFrameDelay(s, 1000, { moving: true, onBattery: false })!;
        expect(d).toBeCloseTo(1000 / MAINS_FPS - FRAME_SLACK_MS, 6);
        // longer than one 120 Hz frame (8.3 ms), shorter than one 60 Hz frame
        expect(d).toBeGreaterThan(1000 / 120);
        expect(d).toBeLessThan(1000 / 60);
    });

    it("draws every display frame while the camera moves on mains power", () => {
        const s = createDrawState();
        noteFrame(s, 1000);
        expect(
            nextFrameDelay(s, 1000, {
                moving: true,
                onBattery: false,
                cameraMoving: true,
            }),
        ).toBe(0);
    });

    it("keeps the battery cap while the camera moves", () => {
        const s = createDrawState();
        noteFrame(s, 1000);
        expect(
            nextFrameDelay(s, 1000, {
                moving: false,
                onBattery: true,
                cameraMoving: true,
            }),
        ).toBeCloseTo(1000 / BATTERY_FPS - FRAME_SLACK_MS, 6);
    });

    it("sleeps once nothing moves and the wake window has passed", () => {
        const s = createDrawState();
        wake(s, 0, 500);
        expect(
            nextFrameDelay(s, 400, { moving: false, onBattery: false }),
        ).toBe(0);
        expect(
            nextFrameDelay(s, 600, { moving: false, onBattery: false }),
        ).toBeNull();
    });

    it("caps the frame rate on battery by waiting out the rest of the frame", () => {
        const s = createDrawState();
        noteFrame(s, 1000);
        const d = nextFrameDelay(s, 1010, {
            moving: true,
            onBattery: true,
        })!;
        expect(d).toBeCloseTo(1000 / BATTERY_FPS - 10 - FRAME_SLACK_MS, 6);
        expect(nextFrameDelay(s, 1050, { moving: true, onBattery: true })).toBe(
            0,
        );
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
            nextFrameDelay(s, 2000, { moving: false, onBattery: false }),
        ).toBe(0);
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
