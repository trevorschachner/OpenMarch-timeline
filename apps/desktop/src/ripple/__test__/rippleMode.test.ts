import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FieldPointer } from "@/field/editor/fieldEditor";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { RippleMode } from "../rippleMode";
import {
    closeRipple,
    openRipple,
    setRippleTarget,
    setRippleWay,
    shownBox,
    showRipple,
    useRippleStore,
    type RippleDrag,
    type RipplePull,
    type RippleTarget,
} from "../rippleStore";

const STEP = 10;
const FIELD = { step: STEP, zoom: 1, countMs: 500 };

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
    along: null,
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
        setRippleWay("box");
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

    it("keeps when each was hit, whom it lets go of as it goes back", () => {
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
            [2, 1200],
            [3, 1200],
        ]);
        expect(pulled().countMs).toBe(500);
    });

    it("draws a box wherever the drag starts, on a performer too", () => {
        for (const from of [60, 80]) {
            mode.press(at(from, 0));
            mode.move(at(130, 60));
            expect(useRippleStore.getState().drag).toMatchObject({
                kind: "box",
                box: { left: from, top: 0, right: 130, bottom: 60 },
            });
            mode.release(at(from, 2), null);
            expect(finish.mock.lastCall![0].kind).toBe("box");
        }
    });

    describe("from a point", () => {
        beforeEach(() => setRippleWay("point"));
        const drop = (from: number, to: number) => {
            mode.press(at(from, 0));
            mode.move(at(to, 0));
        };

        it("grows a ring out from the performer pressed on, whichever way it's dragged", () => {
            expect(shownBox(useRippleStore.getState(), STEP, 1)).toBeNull();
            drop(82, 80 - 45);
            expect(shown().shape.center).toEqual({ x: 80, y: 0 });
            expect([...shown().hits.keys()]).toEqual([1, 2, 3]);
            mode.release(at(80, 90), null);
            expect(pulled().across).toBe(86);
            expect([...pulled().hits.keys()]).toEqual([1, 2, 3, 4]);
        });

        it("starts between them where nobody is near, and puts it back at the start", () => {
            drop(100, 130);
            expect(shown().shape.center).toEqual({ x: 100, y: 0 });
            expect([...shown().hits.keys()]).toEqual([2, 3]);
            mode.release(at(100, 2), null);
            expect(pulled().hits.size).toBe(0);
            // On someone too
            drop(80, 130);
            mode.release(at(83, 0), null);
            expect(pulled().hits.size).toBe(0);
        });

        it("is about those selected; else everyone in no ripple yet, or the whole ripple of one picked", () => {
            const about = (over: Partial<RippleTarget>) => {
                setRippleTarget(target(over));
                drop(80, 130);
                const ids = shown() && [...shown().shape.at.keys()];
                mode.cancel();
                return ids;
            };
            expect(about({ ids: [2, 3] })).toEqual([2, 3]);
            const moves = (ids: number[]) =>
                new Map(
                    [1, 2, 3, 4].map((id) => [
                        id,
                        { start: 9, end: 17, rippled: ids.includes(id) },
                    ]),
                );
            expect(about({ ids: [], windows: moves([4]) })).toEqual([1, 2, 3]);
            const ripple = {
                timelineId: 1,
                windows: new Map(
                    [1, 2, 3].map((id) => [id, { start: 9, end: 13 }]),
                ),
            } as RippleTarget["ripple"];
            expect(about({ ids: [2], ripple })).toEqual([1, 2, 3]);
            // Nobody to follow anybody: nothing is drawn, and nothing is done
            expect(about({ ids: [], windows: moves([1, 2, 3]) })).toBeNull();
            finish.mockReset();
            drop(80, 130);
            mode.release(at(130, 0), null);
            expect(finish).not.toHaveBeenCalled();
        });

        it("picks whoever is clicked still", () => {
            mode.press(at(80, 0));
            mode.release(at(80, 0), { double: false, ownFirst: false });
            expect(tap).toHaveBeenCalledWith({ x: 80, y: 0 });
            expect(finish).not.toHaveBeenCalled();
        });
    });

    it("draws a shape wherever the drag starts, once that way is picked", () => {
        setRippleWay("shape");
        // The box is Box's: nothing to pull until a shape is drawn
        expect(shownBox(useRippleStore.getState(), STEP, 1)).toBeNull();
        for (const from of [14, 40, 60]) {
            mode.press(at(from, 0));
            mode.move(at(100, -40));
            mode.release(at(100, 40), null);
            expect(finish.mock.lastCall![0]).toEqual({
                kind: "loop",
                points: [
                    { x: from, y: 0 },
                    { x: 100, y: -40 },
                    { x: 100, y: 40 },
                ],
            });
        }
    });

    it("draws a new box from a side pressed and dragged along", () => {
        mode.press(at(60, -26));
        mode.move(at(140, -24));
        mode.release(at(140, 24), null);
        expect(finish.mock.lastCall![0].kind).toBe("box");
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
            setRippleWay("shape");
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
            { target: target(), drawn: null, way: "box", ...over },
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

    it("is each way's own: a box goes round them, a shape is only there once drawn, an order has none", () => {
        const about = target({ ids: [1, 2] });
        const outline = [
            { x: 20, y: -50 },
            { x: 100, y: -50 },
            { x: 60, y: 50 },
        ];
        const shape = { ...drawn, outline };
        expect(box({ target: about, way: "shape" })).toBeUndefined();
        expect(box({ target: about, way: "shape", drawn })).toBeUndefined();
        expect(box({ target: about, way: "shape", drawn: shape })).toEqual(
            drawn.box,
        );
        expect(box({ target: about, drawn: shape })).not.toEqual(drawn.box);
        expect(box({ target: about, way: "order", drawn })).toBeUndefined();
    });

    it("isn't there for nobody, or one alone", () => {
        expect(box({ target: target({ ids: [] }) })).toBeUndefined();
        expect(box({ target: target({ ids: [3] }) })).toBeUndefined();
    });
});
