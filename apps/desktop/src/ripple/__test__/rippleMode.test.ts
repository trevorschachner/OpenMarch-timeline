import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FieldPointer } from "@/field/editor/fieldEditor";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { RippleMode } from "../rippleMode";
import {
    closeRipple,
    openRipple,
    setRippleTarget,
    shownBox,
    showRipple,
    useRippleStore,
    type RippleDrag,
    type RipplePull,
    type RippleTarget,
    type RippleThread,
} from "../rippleStore";

const STEP = 10;
const FIELD = { step: STEP, zoom: 1, countMs: 500, reach: 10 };

/** Four performers in a line, 40 apart from (40, 0) */
const target = (over: Partial<RippleTarget> = {}): RippleTarget => ({
    box: { start: 9, end: 17 } as RippleTarget["box"],
    at: new Map([1, 2, 3, 4].map((id) => [id, { x: id * 40, y: 0 }])),
    to: new Map(),
    ids: [1, 2, 3, 4],
    noneCan: false,
    ripple: null,
    join: null,
    windows: new Map(),
    suggested: null,
    ...over,
});

const at = (x: number, y: number): FieldPointer =>
    ({ field: { x, y }, screen: { x, y }, kind: "mouse" }) as FieldPointer;

describe("the Ripple tool's presses", () => {
    const finish = vi.fn<(drag: RippleDrag) => void>();
    const tap = vi.fn();
    let now = 0;
    let mode: RippleMode;

    beforeEach(() => {
        vi.stubGlobal("requestAnimationFrame", undefined);
        finish.mockReset();
        tap.mockReset();
        now = 0;
        useTimelineSelectionStore.setState({
            selection: { kind: "range", start: 9, end: 17 },
        });
        openRipple();
        setRippleTarget(target());
        mode = new RippleMode({
            field: () => FIELD,
            finish,
            tap,
            began: vi.fn(),
            now: () => now,
        });
    });
    afterEach(() => {
        closeRipple();
        vi.unstubAllGlobals();
    });

    const pulled = () => finish.mock.lastCall![0] as RipplePull;
    const shown = () => useRippleStore.getState().drag as RipplePull;

    it("goes round the performers, who are hit as a side is pulled over them", () => {
        // 26 clear of them: the left side is at 14
        const { box } = shownBox(useRippleStore.getState(), STEP, 1)!;
        expect(box).toEqual({ left: 14, top: -26, right: 186, bottom: 26 });
        mode.press(at(17, 5));
        mode.move(at(90, 8));
        expect(shown()).toMatchObject({ kind: "pull", side: "left" });
        expect([...shown().hits.keys()]).toEqual([1, 2]);
        // Back again: only who it's over
        mode.move(at(50, 8));
        expect([...shown().hits.keys()]).toEqual([1]);
        mode.release(at(130, 8), null);
        expect([...pulled().hits.keys()]).toEqual([1, 2, 3]);
        expect(useRippleStore.getState().drag).toBeNull();
    });

    it("hits nobody when the side is put back", () => {
        mode.press(at(186, 0));
        mode.move(at(100, 0));
        mode.release(at(186, 0), null);
        expect(pulled()).toMatchObject({ side: "right", across: 0 });
        expect(pulled().hits.size).toBe(0);
    });

    it("keeps when each was hit, by hand, and never goes back", () => {
        showRipple({ hand: true });
        mode.press(at(14, 0));
        now = 300;
        mode.move(at(41, 0));
        now = 900;
        mode.move(at(81, 0));
        now = 1000;
        mode.move(at(50, 0));
        now = 1200;
        mode.release(at(121, 0), null);
        expect([...pulled().hits]).toEqual([
            [1, 300],
            [2, 900],
            [3, 1200],
        ]);
        expect(pulled()).toMatchObject({ hand: true, countMs: 500, began: 0 });
    });

    it("draws a box from inside it or beside it, and a loop once it comes round", () => {
        mode.press(at(60, 0));
        mode.move(at(130, 60));
        expect(useRippleStore.getState().drag).toMatchObject({
            kind: "box",
            box: { left: 60, top: 0, right: 130, bottom: 60 },
        });
        for (const [x, y] of [
            [130, -60],
            [60, -60],
            [60, -5],
        ] as const)
            mode.move(at(x, y));
        expect(useRippleStore.getState().drag?.kind).toBe("loop");
        mode.release(at(60, -2), null);
        expect(finish.mock.lastCall![0].kind).toBe("loop");
    });

    it("circles some from the edge of the box, along it or across", () => {
        const round = [
            [60, -24],
            [140, -24],
            [140, 24],
            [60, 24],
            [60, -20],
        ] as const;
        // Along the top first, then the other way round, down through it
        for (const points of [round, [...round].reverse()]) {
            mode.press(at(...points[0]!));
            for (const p of points.slice(1)) mode.move(at(...p));
            mode.release(at(...points.at(-1)!), null);
            expect(finish.mock.lastCall![0].kind).toBe("loop");
        }
        // Across the box and straight back is a side put back
        mode.press(at(100, -26));
        mode.move(at(100, 20));
        mode.release(at(104, -26), null);
        expect(pulled()).toMatchObject({ kind: "pull", across: 0 });
    });

    it("taps on a click, on a side too", () => {
        mode.press(at(14, 0));
        mode.release(at(15, 0), { double: false, ownFirst: false });
        expect(tap).toHaveBeenCalledWith({ x: 15, y: 0 });
        expect(finish).not.toHaveBeenCalled();
    });

    it("does nothing on another page than it was drawn on", () => {
        mode.press(at(14, 0));
        mode.move(at(100, 0));
        useTimelineSelectionStore.setState({
            selection: { kind: "range", start: 17, end: 25 },
        });
        mode.release(at(120, 0), null);
        expect(finish).not.toHaveBeenCalled();
    });

    it("pulls a side though somebody outside the box stands under it, and inside it goes by the nearer", () => {
        const beside = new Map([...target().at, [9, { x: 12, y: 0 }]]);
        setRippleTarget(target({ at: beside }));
        expect(mode.cursorAt(at(12, 0))).toBe("grab");
        mode.press(at(12, 0));
        mode.move(at(90, 0));
        expect(shown()).toMatchObject({ kind: "pull", side: "left" });
        mode.cancel();
        // By finger both are in reach: 1 stands at 40, and the side is at 14
        const finger = (x: number) =>
            ({ ...at(x, 0), kind: "touch" }) as FieldPointer;
        expect(mode.cursorAt(finger(24))).toBe("grab");
        expect(mode.cursorAt(finger(30))).toBe("pointer");
    });

    describe("from a performer", () => {
        const drawn = () => finish.mock.lastCall![0] as RippleThread;
        const through = (...points: (readonly [number, number])[]) => {
            mode.press(at(...points[0]!));
            for (const p of points.slice(1)) {
                now += 250;
                mode.move(at(...p));
            }
            mode.release(at(...points.at(-1)!), null);
            return [...drawn().hits];
        };

        it("draws the order through them, and when each was passed", () => {
            expect(
                through([121, 3], [100, 30], [80, 2], [40, 4], [80, 0]),
            ).toEqual([
                [3, 0],
                [2, 500],
                [1, 750],
            ]);
            expect(drawn().kind).toBe("thread");
            expect(useRippleStore.getState().drag).toBeNull();
        });

        it("goes through several passed in one move, and stays an order when it comes round", () => {
            expect(
                through([40, 0], [160, 0], [160, 60], [40, 60], [40, 8]).map(
                    ([id]) => id,
                ),
            ).toEqual([1, 2, 3, 4]);
            expect(drawn().kind).toBe("thread");
        });

        it("goes only through those selected, or from anyone else, those who don't ripple", () => {
            setRippleTarget(target({ ids: [1, 3, 4] }));
            expect(through([40, 0], [160, 0]).map(([id]) => id)).toEqual([
                1, 3, 4,
            ]);
            setRippleTarget(
                target({
                    ids: [1],
                    windows: new Map([
                        [3, { start: 9, end: 13, rippled: true }],
                    ]),
                }),
            );
            expect(through([80, 0], [160, 0]).map(([id]) => id)).toEqual([
                2, 4,
            ]);
        });

        it("draws the order though who stands there is only read during the drag, or after it", async () => {
            const ids = () => [...drawn().hits.keys()];
            useRippleStore.setState({ target: null, reading: true });
            mode.press(at(40, 0));
            mode.move(at(80, 0));
            expect(useRippleStore.getState().drag?.kind).toBe("box");
            setRippleTarget(target());
            mode.move(at(120, 0));
            mode.release(at(122, 0), null);
            expect(ids()).toEqual([1, 2, 3]);

            finish.mockReset();
            useRippleStore.setState({ target: null, reading: true });
            mode.press(at(160, 0));
            mode.release(at(80, 0), null);
            expect(finish).not.toHaveBeenCalled();
            setRippleTarget(target());
            await vi.waitFor(() => expect(finish).toHaveBeenCalled());
            expect(ids()).toEqual([4, 3, 2]);
        });

        it("still picks one on a click", () => {
            mode.press(at(82, 0));
            mode.release(at(82, 1), { double: false, ownFirst: false });
            expect(tap).toHaveBeenCalledWith({ x: 82, y: 1 });
            expect(finish).not.toHaveBeenCalled();
            expect(mode.cursorAt(at(82, 0))).toBe("pointer");
        });
    });

    describe("the knob", () => {
        const shape = () => shownBox(useRippleStore.getState(), STEP, 1)!;
        // 30 over the top side, which is at -26; the box's middle is at (100, 0)
        const knob = at(100, -56);

        it("turns the box about its middle, round the same performers", () => {
            expect(mode.cursorAt(knob)).toBe("grab");
            expect(useRippleStore.getState().hover).toBe("knob");
            mode.press(knob);
            mode.move(at(150, -50));
            mode.release(at(158, 0), null);
            const drag = finish.mock.lastCall![0];
            if (drag.kind !== "turn") throw new Error(drag.kind);
            expect(drag.shape.box.turn).toBeCloseTo(Math.PI / 2);
            expect([...drag.shape.at.keys()]).toEqual([1, 2, 3, 4]);
            showRipple({ drawn: { ...drag.shape, on: "9:17" } });
            expect(shape().box.turn).toBeCloseTo(Math.PI / 2);
            // Its left side is at the top now, 26 clear of the line
            expect(mode.cursorAt(at(100, -26))).toBe("grab");
            expect(useRippleStore.getState().hover).toBe("left");
        });

        it("turns by 15°, and with Shift by one", () => {
            const turnTo = (shift: boolean) => {
                mode.press(knob);
                const to = { ...at(117, -53), shift } as FieldPointer;
                mode.release(to, null);
                const drag = finish.mock.lastCall![0];
                if (drag.kind !== "turn") throw new Error(drag.kind);
                return Math.round(((drag.shape.box.turn ?? 0) * 180) / Math.PI);
            };
            expect(turnTo(false)).toBe(15);
            expect(turnTo(true)).toBe(18);
        });

        it("turns the box round a shape drawn, and leaves the shape", () => {
            const outline = [
                { x: 20, y: -20 },
                { x: 180, y: -20 },
                { x: 100, y: 40 },
            ];
            showRipple({
                drawn: {
                    box: { left: 20, top: -20, right: 180, bottom: 40 },
                    at: target().at,
                    outline,
                    on: "9:17",
                },
            });
            expect(shape().outline).toBe(outline);
            // Middle (100, 10), knob at (100, -50)
            mode.press(at(100, -50));
            mode.release(at(160, 10), null);
            const drag = finish.mock.lastCall![0];
            if (drag.kind !== "turn") throw new Error(drag.kind);
            expect(drag.shape.outline).toBe(outline);
            expect(drag.shape.box.turn).toBeCloseTo(Math.PI / 2);
        });
    });

    it("says which side the pointer is on", () => {
        expect(mode.cursorAt(at(14, 0))).toBe("grab");
        expect(useRippleStore.getState().hover).toBe("left");
        expect(mode.cursorAt(at(100, 0))).toBe("crosshair");
        expect(useRippleStore.getState().hover).toBeNull();
    });
});

describe("shownBox", () => {
    const drawn = {
        box: { left: 20, top: -50, right: 100, bottom: 50 },
        at: new Map([
            [1, { x: 40, y: 0 }],
            [2, { x: 80, y: 0 }],
        ]),
        on: "9:17",
    };
    const box = (over: Partial<Parameters<typeof shownBox>[0]>) =>
        shownBox(
            { target: target(), drawn: null, picked: null, ...over },
            STEP,
            1,
        )?.box;
    beforeEach(() =>
        useTimelineSelectionStore.setState({
            selection: { kind: "range", start: 9, end: 17 },
        }),
    );

    it("is as it was drawn, while it's about just those in it", () => {
        const about = target({ ids: [2, 1] });
        expect(box({ target: about, drawn })).toEqual(drawn.box);
        expect(box({ target: null, drawn })).toEqual(drawn.box);
        expect(box({ drawn })).not.toEqual(drawn.box);
        // One of them stands elsewhere now
        const moved = target({
            ids: [1, 2],
            at: new Map([
                [1, { x: 40, y: 0 }],
                [2, { x: 80, y: 70 }],
            ]),
        });
        expect(box({ target: moved, drawn })).not.toEqual(drawn.box);
        expect(
            box({ target: null, drawn: { ...drawn, on: "17:25" } }),
        ).toBeUndefined();
    });

    it("keeps a shape drawn round some picked from their ripple, and no box", () => {
        const ripple = {
            windows: new Map([1, 2, 3, 4].map((id) => [id, {}])),
        } as unknown as RippleTarget["ripple"];
        const about = {
            target: target({ ids: [1, 2], ripple }),
            picked: "1,2",
        };
        expect(box(about)).toBeUndefined();
        expect(box({ ...about, drawn })).toBeUndefined();
        const outline = [
            { x: 20, y: -50 },
            { x: 100, y: -50 },
            { x: 60, y: 50 },
        ];
        expect(box({ ...about, drawn: { ...drawn, outline } })).toEqual(
            drawn.box,
        );
    });

    it("isn't there for nobody, or one alone", () => {
        expect(box({ target: target({ ids: [] }) })).toBeUndefined();
        expect(box({ target: target({ ids: [3] }) })).toBeUndefined();
    });
});
