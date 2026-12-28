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

    it("isn't there for nobody, or one alone", () => {
        expect(box({ target: target({ ids: [] }) })).toBeUndefined();
        expect(box({ target: target({ ids: [3] }) })).toBeUndefined();
    });
});
