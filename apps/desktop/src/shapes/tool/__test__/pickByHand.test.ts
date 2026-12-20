import { afterEach, beforeEach, describe, expect, it } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { rowTool } from "../../__test__/fakeRowKind";
import { setShapeField } from "../../field/shapeField";
import { shapeContextFor } from "../../field/shapeFieldContext";
import type { XY } from "../../types";
import {
    acceptNextPick,
    canUndoPick,
    guessedCount,
    hoverPick,
    layOutPicks,
    movePick,
    pickDrawing,
    pressPick,
    pressToPick,
    releasePick,
    setPlacedPickSubject,
    stepPickMark,
    stopPicking,
    togglePicking,
    undoPick,
    undoPickOrShape,
    usePickStore,
    type PickSubject,
} from "../pickByHand";
import {
    closeShapeTool,
    openShapeTool,
    updateTool,
    useShapeToolStore,
} from "../shapeToolStore";
import { toolEnvFor } from "../toolEnv";
import {
    openTool,
    pointerMove,
    press,
    release,
    setOrder,
    slotsOf,
    startsOf,
    undo,
} from "../toolMachine";

/**
 * Picking who goes where by hand, the session (09-who-goes-where.md, 2026-12-05), on a placed
 * shape's stand-in and on the open shape: a click sends a marcher to the mark, a drag trades or
 * slides, the run is guessed after two clicks and Tab takes it, Undo brings back the marks, an
 * option starts over, and a press on a start begins picking.
 */

const fieldProperties =
    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const field = () => ({
    fieldProperties,
    zoom: () => 1,
    marchers: () => [],
    drawn: () => new Map(),
});

/** Far enough apart that a press reaches only the one under it */
const GAP = 100;
const row = (n: number, y: number): XY[] =>
    Array.from({ length: n }, (_, i) => ({ x: i * GAP, y }));

/**
 * A placed shape's stand-in: marchers in a row, spots in a row below, each change saved as one
 * undo step the way the placed subject saves it, with how many steps were saved and undone. An
 * option lays everyone out in order, or backwards for Reverse
 */
function placedSubject(start: readonly number[]) {
    const marchers = row(start.length, 0);
    const spots = row(start.length, 400);
    const state = {
        assignment: [...start],
        steps: [] as number[][],
        saved: 0,
        undone: 0,
        byHand: 0,
        isByHand: false,
    };
    const save = (next: number[]) => {
        if (next.every((slot, m) => slot === state.assignment[m])) return false;
        state.steps.push(state.assignment);
        state.assignment = next;
        state.saved++;
        // Every save is By hand
        state.isByHand = true;
        return true;
    };
    const subject: PickSubject = {
        about: "placed",
        points: () => ({ marchers, spots }),
        assignment: () => state.assignment,
        ids: () => marchers.map((_, i) => i + 1),
        pair(pairs) {
            const next = [...state.assignment];
            for (const [m, slot] of pairs) {
                const there = next.indexOf(slot);
                if (there >= 0 && there !== m) next[there] = next[m]!;
                next[m] = slot;
            }
            return save(next);
        },
        undo() {
            state.undone++;
            const was = state.steps.pop();
            if (was) state.assignment = was;
        },
        hand() {
            if (state.isByHand) return false;
            state.isByHand = true;
            state.byHand++;
            return true;
        },
        layOut: (choice) =>
            save(
                start.map((_, m) =>
                    choice === "reverse" ? start.length - 1 - m : m,
                ),
            ),
    };
    setPlacedPickSubject(() => subject);
    return { marchers, spots, state };
}

/** {@link placedSubject}, with picking turned on (W) */
function placed(start: readonly number[]) {
    const made = placedSubject(start);
    togglePicking();
    return made;
}

const session = () => usePickStore.getState().session!;
const click = (at: XY) => {
    pressPick(at);
    releasePick({ click: true });
};
const drag = (from: XY, to: XY, shift = false) => {
    pressPick(from);
    movePick({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
    movePick(to);
    releasePick({ click: false, shift });
};

beforeEach(() => {
    setShapeField({
        fieldProperties: () => fieldProperties,
        zoom: () => 1,
        marchers: () => [],
        drawn: () => new Map(),
    });
});

afterEach(() => {
    stopPicking();
    setPlacedPickSubject(null);
    closeShapeTool();
    setShapeField(null);
});

describe("starting", () => {
    it("marks the first spot, with nothing set by hand and nothing to undo", () => {
        const { state } = placed([3, 2, 1, 0]);
        expect(session()).toMatchObject({ hand: [], mark: 0, dir: 1 });
        expect(canUndoPick(session())).toBe(false);
        // Picking by hand is choosing By hand
        expect(state.byHand).toBe(1);
    });

    it("draws everyone's walk, thin, and names where they start, none at the spots", () => {
        const { marchers, spots } = placed([3, 2, 1, 0]);
        const drawing = pickDrawing()!;
        expect(drawing.lines).toEqual(
            marchers.map((from, m) => ({
                from,
                to: spots[3 - m]!,
                hand: false,
            })),
        );
        expect(drawing.mark).toEqual(spots[0]);
        expect(drawing.names).toHaveLength(4);
        expect(drawing.spotNames).toEqual([]);
        expect(drawing.guessed).toEqual([]);
        expect(drawing.spotsHand).toEqual([false, false, false, false]);
    });
});

describe("a click on a marcher", () => {
    it("sends them to the marked spot, whoever stood there taking theirs, as one undo step", () => {
        const { marchers, state } = placed([3, 2, 1, 0]);
        click(marchers[0]!);
        // Marcher 0 on spot 0; marcher 3, who stood there, on 0's old spot
        expect(state.assignment).toEqual([0, 2, 1, 3]);
        expect(state.saved).toBe(1);
        expect(session()).toMatchObject({ hand: [0], mark: 1, clicks: [0] });
        expect(pickDrawing()!.lines[0]).toMatchObject({ hand: true });
        expect(pickDrawing()!.spotsHand).toEqual([true, false, false, false]);
    });

    it("takes the by-hand mark off the spot the bumped marcher goes back to", () => {
        const { marchers, spots, state } = placed([0, 1, 2, 3]);
        // Marcher 2 onto spot 0 (set by hand), then, with the mark back on 0, marcher 1
        click(marchers[2]!);
        expect(session().hand).toEqual([0]);
        click(spots[0]!);
        click(marchers[1]!);
        // Marcher 2 went back to spot 1, which was never set by hand
        expect(state.assignment).toEqual([2, 0, 1, 3]);
        expect(session().hand).toEqual([0]);
    });

    it("already on the marked spot saves nothing, but sets it by hand and moves on", () => {
        const { marchers, state } = placed([0, 1, 2, 3]);
        click(marchers[0]!);
        expect(state.saved).toBe(0);
        expect(session()).toMatchObject({ hand: [0], mark: 1 });
        // Undo brings the mark back without touching the shape
        undoPick();
        expect(state.undone).toBe(0);
        expect(session()).toMatchObject({ hand: [], mark: 0 });
    });

    it("shows their drill number at the spot once it's set by hand", () => {
        const { marchers, spots } = placed([3, 2, 1, 0]);
        click(marchers[2]!);
        expect(pickDrawing()!.spotNames).toEqual([{ at: spots[0]!, text: "" }]);
        expect(pickDrawing()!.handIds).toEqual([3]);
    });
});

describe("the mark", () => {
    it("moves to a spot clicked, and goes on from there the way it moved", () => {
        const { marchers, spots, state } = placed([0, 1, 2, 3]);
        click(spots[3]!);
        expect(session()).toMatchObject({ mark: 3, dir: 1 });
        click(spots[2]!);
        expect(session()).toMatchObject({ mark: 2, dir: -1 });
        // Moving the mark is no undo step
        expect(canUndoPick(session())).toBe(false);
        click(marchers[0]!);
        expect(state.assignment[0]).toBe(2);
        expect(session().mark).toBe(1);
    });

    it("moves one spot with the arrows, which set its way", () => {
        placed([0, 1, 2, 3]);
        stepPickMark(1);
        stepPickMark(1);
        expect(session()).toMatchObject({ mark: 2, dir: 1 });
        stepPickMark(-1);
        expect(session()).toMatchObject({ mark: 1, dir: -1 });
        expect(canUndoPick(session())).toBe(false);
    });

    it("is gone once every spot is set by hand, and a spot clicked brings it back", () => {
        const { marchers, spots } = placed([0, 1]);
        click(marchers[0]!);
        click(marchers[1]!);
        expect(session().mark).toBeNull();
        expect(pickDrawing()!.mark).toBeNull();
        click(spots[1]!);
        expect(session().mark).toBe(1);
    });
});

describe("a drag from a marcher", () => {
    it("onto a spot trades them with whoever was there, the mark staying put", () => {
        const { marchers, spots, state } = placed([0, 1, 2, 3]);
        drag(marchers[0]!, spots[2]!);
        expect(state.assignment).toEqual([2, 1, 0, 3]);
        expect(state.saved).toBe(1);
        expect(session()).toMatchObject({ hand: [2], mark: 0, clicks: [] });
    });

    it("draws a line to the pointer, snapped to the spot in reach, and no mark meanwhile", () => {
        const { marchers, spots } = placed([0, 1, 2, 3]);
        pressPick(marchers[0]!);
        movePick({ x: 150, y: 200 });
        expect(pickDrawing()!.drag).toEqual({
            from: marchers[0],
            to: { x: 150, y: 200 },
            over: null,
        });
        expect(pickDrawing()!.mark).toBeNull();
        // Near spot 2, not on it
        movePick({ x: spots[2]!.x + 8, y: spots[2]!.y - 8 });
        expect(pickDrawing()!.drag).toEqual({
            from: marchers[0],
            to: spots[2],
            over: spots[2],
        });
        releasePick({ click: false });
        expect(pickDrawing()!.drag).toBeNull();
    });

    it("with Shift slides everyone between over one spot, as one undo step", () => {
        const { marchers, spots, state } = placed([0, 1, 2, 3]);
        drag(marchers[0]!, spots[3]!, true);
        expect(state.assignment).toEqual([3, 0, 1, 2]);
        expect(state.saved).toBe(1);
        expect(session().hand).toEqual([3]);
        undoPick();
        expect(state.assignment).toEqual([0, 1, 2, 3]);
        expect(state.undone).toBe(1);
        expect(session().hand).toEqual([]);
    });

    it("slides the by-hand marks along with the marchers", () => {
        const { marchers, spots } = placed([0, 1, 2, 3]);
        click(spots[2]!);
        click(marchers[2]!);
        expect(session().hand).toEqual([2]);
        drag(marchers[0]!, spots[3]!, true);
        expect(session().hand).toEqual([1, 3]);
    });

    it("that ends on no spot changes nothing", () => {
        const { marchers, state } = placed([0, 1, 2, 3]);
        drag(marchers[0]!, { x: 150, y: 200 });
        expect(state.saved).toBe(0);
        expect(canUndoPick(session())).toBe(false);
        expect(session().drag).toBeNull();
    });

    it("ends the run of clicks, so no guess shows after it", () => {
        const { marchers, spots } = placed([3, 2, 1, 0]);
        click(marchers[0]!);
        click(marchers[1]!);
        expect(guessedCount(session())).toBe(2);
        drag(marchers[3]!, spots[2]!);
        expect(guessedCount(session())).toBe(0);
    });
});

describe("pointing at a marcher", () => {
    it("makes their walk stand out, fades the others and shows where a click would send them", () => {
        const { marchers, spots } = placed([3, 2, 1, 0]);
        hoverPick(marchers[1]!);
        const drawing = pickDrawing()!;
        expect(drawing.lines[1]).toMatchObject({ strong: true });
        expect(drawing.lines[0]).toMatchObject({ faded: true });
        expect(drawing.preview).toEqual({ from: marchers[1], to: spots[0] });
        // Their drill number shows at the spot they go to now
        expect(drawing.spotNames).toEqual([{ at: spots[2]!, text: "" }]);
        hoverPick(null);
        expect(pickDrawing()!.preview).toBeNull();
        expect(pickDrawing()!.lines[1]).not.toHaveProperty("strong");
    });

    it("shows no preview for the marcher already going to the marked spot", () => {
        const { marchers } = placed([3, 2, 1, 0]);
        hoverPick(marchers[3]!);
        expect(pickDrawing()!.preview).toBeNull();
    });

    it("says whether a press there would do something", () => {
        const { marchers, spots } = placed([3, 2, 1, 0]);
        expect(hoverPick(marchers[0]!)).toBe(true);
        expect(hoverPick(spots[0]!)).toBe(true);
        expect(hoverPick({ x: 150, y: 200 })).toBe(false);
    });
});

describe("the guess", () => {
    it("shows nothing before two marchers were clicked", () => {
        const { marchers } = placed([3, 2, 1, 0]);
        click(marchers[0]!);
        expect(guessedCount(session())).toBe(0);
        expect(pickDrawing()!.guessed).toEqual([]);
    });

    it("shows the rest of the run, dashed, after two clicks in a row", () => {
        const { marchers, spots } = placed([3, 2, 1, 0]);
        click(marchers[0]!);
        click(marchers[1]!);
        expect(guessedCount(session())).toBe(2);
        expect(pickDrawing()!.guessed).toEqual([
            { from: marchers[2], to: spots[2] },
            { from: marchers[3], to: spots[3] },
        ]);
        // The walks into those spots give way to the guess: only the two set by hand are drawn
        expect(pickDrawing()!.lines).toHaveLength(2);
    });

    it("is taken whole by Tab, as one undo step", () => {
        const { marchers, state } = placed([1, 0, 3, 2]);
        click(marchers[0]!);
        click(marchers[1]!);
        const savedBefore = state.saved;
        acceptNextPick();
        // Marchers 2 and 3 both changed spots, in one step
        expect(state.assignment).toEqual([0, 1, 2, 3]);
        expect(state.saved).toBe(savedBefore + 1);
        expect(session()).toMatchObject({ hand: [0, 1, 2, 3], mark: null });
        // One undo takes the whole run back, and the guess shows again
        undoPick();
        expect(state.undone).toBe(1);
        expect(session()).toMatchObject({ hand: [0, 1], mark: 2 });
        expect(guessedCount(session())).toBe(2);
    });

    it("updates when the writer clicks on instead", () => {
        const { marchers, spots } = placed([4, 3, 2, 1, 0]);
        click(marchers[0]!);
        click(marchers[1]!);
        // Not the one guessed (2): 4, a jump away, so the run goes on beside 4
        click(marchers[4]!);
        expect(pickDrawing()!.guessed).toEqual([
            { from: marchers[3], to: spots[3] },
            { from: marchers[2], to: spots[4] },
        ]);
    });

    it("does nothing on Tab with no guess", () => {
        const { state } = placed([3, 2, 1, 0]);
        acceptNextPick();
        expect(state.saved).toBe(0);
        expect(canUndoPick(session())).toBe(false);
    });
});

describe("Undo", () => {
    it("takes back the last change, with what was set by hand and the mark as they were", () => {
        const { marchers, spots, state } = placed([3, 2, 1, 0]);
        click(marchers[0]!);
        drag(marchers[1]!, spots[3]!);
        expect(session().hand).toEqual([0, 3]);
        undoPick();
        expect(state.assignment).toEqual([0, 2, 1, 3]);
        expect(session()).toMatchObject({ hand: [0], mark: 1, clicks: [0] });
        undoPick();
        expect(state.assignment).toEqual([3, 2, 1, 0]);
        expect(session()).toMatchObject({ hand: [], mark: 0, clicks: [] });
        expect(canUndoPick(session())).toBe(false);
    });

    it("does nothing with nothing done this session", () => {
        const { state } = placed([3, 2, 1, 0]);
        undoPick();
        expect(state.undone).toBe(0);
        expect(usePickStore.getState().session).not.toBeNull();
    });
});

describe("an option chosen in the Who goes where menu", () => {
    it("lays everyone out by it again, clears what was set by hand and keeps picking", () => {
        const { marchers, state } = placed([3, 2, 1, 0]);
        click(marchers[1]!);
        stepPickMark(1);
        expect(session().hand).toEqual([0]);
        layOutPicks("keep");
        expect(state.assignment).toEqual([0, 1, 2, 3]);
        expect(session()).toMatchObject({
            hand: [],
            mark: 0,
            dir: 1,
            clicks: [],
        });
        expect(usePickStore.getState().session).not.toBeNull();
    });

    it("is one step, which Undo takes back with the marks", () => {
        const { marchers, state } = placed([3, 2, 1, 0]);
        click(marchers[1]!);
        const before = [...state.assignment];
        layOutPicks("keep");
        undoPick();
        expect(state.assignment).toEqual(before);
        expect(session()).toMatchObject({ hand: [0], mark: 1, clicks: [1] });
    });

    it("that changes nobody's spot still clears what was set by hand", () => {
        const { marchers, state } = placed([0, 1, 2, 3]);
        click(marchers[0]!);
        layOutPicks("keep");
        expect(state.saved).toBe(0);
        expect(session().hand).toEqual([]);
        undoPick();
        expect(state.undone).toBe(0);
        expect(session().hand).toEqual([0]);
    });
});

describe("a press on a marcher's start, not picking yet", () => {
    it("starts picking with that press: a click sends them to the mark", () => {
        const { marchers, state } = placedSubject([3, 2, 1, 0]);
        expect(pressToPick(marchers[0]!)).toBe(true);
        releasePick({ click: true });
        expect(state.assignment).toEqual([0, 2, 1, 3]);
        expect(session()).toMatchObject({ hand: [0], mark: 1 });
        // The change saved set By hand with it: no second step for that
        expect(state.saved).toBe(1);
        expect(state.byHand).toBe(0);
    });

    it("a click on a marcher already on the marked spot still sets By hand", () => {
        const { marchers, state } = placedSubject([0, 1, 2, 3]);
        expect(pressToPick(marchers[0]!)).toBe(true);
        releasePick({ click: true });
        expect(state.saved).toBe(0);
        expect(state.byHand).toBe(1);
        expect(session()).toMatchObject({ hand: [0], mark: 1 });
    });

    it("a drag onto a spot trades, and picking goes on", () => {
        const { marchers, spots, state } = placedSubject([0, 1, 2, 3]);
        expect(pressToPick(marchers[0]!)).toBe(true);
        movePick({ x: 150, y: 200 });
        movePick(spots[2]!);
        releasePick({ click: false });
        expect(state.assignment).toEqual([2, 1, 0, 3]);
        expect(usePickStore.getState().session).not.toBeNull();
    });

    it("a drag that ends on no spot leaves no picking behind, and nothing set By hand", () => {
        const { marchers, state } = placedSubject([0, 1, 2, 3]);
        expect(pressToPick(marchers[0]!)).toBe(true);
        movePick({ x: 150, y: 200 });
        releasePick({ click: false });
        expect(usePickStore.getState().session).toBeNull();
        expect(state.saved).toBe(0);
        expect(state.byHand).toBe(0);
    });

    it("off every start starts nothing", () => {
        const { spots } = placedSubject([0, 1, 2, 3]);
        expect(pressToPick({ x: 150, y: 200 })).toBe(false);
        expect(pressToPick(spots[0]!)).toBe(false);
        expect(usePickStore.getState().session).toBeNull();
    });

    it("starts nothing with no shape to pick on", () => {
        expect(pressToPick({ x: 0, y: 0 })).toBe(false);
    });
});

describe("on the open shape", () => {
    const tool = () => useShapeToolStore.getState().tool!;

    /**
     * Four marchers in a row, a row drawn above them: the starts and the spots. Laid out by
     * `order`: Reverse has everyone crossing over, so every click is a change
     */
    function openRow(order: "reverse" | "nearest" = "reverse") {
        const env = toolEnvFor(field());
        const ctx = shapeContextFor(field());
        const marchers = Array.from({ length: 4 }, (_, i) => ({
            id: i + 1,
            at: { x: 300 + i * GAP, y: 900 },
            drillRank: i,
            // Their order along a line, which Reverse runs backwards
            along: i,
        }));
        let t = openTool(rowTool, marchers);
        t = press(t, { x: 300, y: 300 }, env);
        t = pointerMove(t, { x: 300 + 3 * GAP, y: 300 }, env);
        t = release(t, ctx);
        t = setOrder(t, order, ctx);
        openShapeTool(t, null, null);
        return { starts: startsOf(tool()), spots: slotsOf(tool(), ctx), ctx };
    }

    it("W sets it By hand, and a click sends a marcher to the mark as one undo step", () => {
        const { starts } = openRow();
        const start = [...tool().assignment!];
        togglePicking();
        expect(tool().order).toBe("hand");
        const m = start.indexOf(3);
        click(starts[m]!);
        expect(tool().assignment![m]).toBe(0);
        expect(session()).toMatchObject({ hand: [0], mark: 1 });
        undoPick();
        expect(tool().assignment).toEqual(start);
        expect(tool().order).toBe("hand");
        expect(session()).toMatchObject({ hand: [], mark: 0 });
    });

    it("a Shift drag slides as one undo step", () => {
        const { starts, spots } = openRow();
        togglePicking();
        const start = [...tool().assignment!];
        const past = tool().past.length;
        const m = start.indexOf(0);
        drag(starts[m]!, spots[3]!, true);
        expect(tool().past.length).toBe(past + 1);
        expect(tool().assignment![m]).toBe(3);
        // Everyone else moved down one spot
        start.forEach((slot, i) => {
            if (i !== m) expect(tool().assignment![i]).toBe(slot - 1);
        });
        undoPick();
        expect(tool().assignment).toEqual(start);
    });

    it("Tab takes the guessed run as one undo step", () => {
        const { starts } = openRow("nearest");
        togglePicking();
        const start = [...tool().assignment!];
        expect(start).toEqual([0, 1, 2, 3]);
        // Everyone one spot down the line: marchers 1 and 2 clicked, 3 and 0 guessed
        click(starts[1]!);
        click(starts[2]!);
        const past = tool().past.length;
        expect(guessedCount(session())).toBe(2);
        acceptNextPick();
        expect(tool().assignment).toEqual([3, 0, 1, 2]);
        expect(tool().past.length).toBe(past + 1);
        undoPick();
        undoPick();
        undoPick();
        expect(tool().assignment).toEqual(start);
    });

    it("an option lays everyone out again, still By hand, as one undo step", () => {
        const { starts } = openRow();
        togglePicking();
        const start = [...tool().assignment!];
        // The marcher on the last spot, onto the first
        const m = start.indexOf(3);
        click(starts[m]!);
        expect(tool().assignment).not.toEqual(start);
        const past = tool().past.length;
        layOutPicks("reverse");
        expect(tool().order).toBe("hand");
        expect(tool().assignment).toEqual(start);
        expect(tool().past.length).toBe(past + 1);
        expect(session()).toMatchObject({ hand: [], mark: 0 });
        undoPick();
        expect(tool().assignment![m]).toBe(0);
        expect(session()).toMatchObject({ hand: [0], mark: 1 });
        undoPick();
        expect(tool().assignment).toEqual(start);
    });

    it("the undo shortcut with nothing done this session is the shape's own undo", () => {
        openRow();
        togglePicking();
        expect(tool().order).toBe("hand");
        undoPickOrShape();
        // The step that set By hand
        expect(tool().order).toBe("reverse");
    });

    it("a press on a start begins picking, and By hand with it", () => {
        const { starts } = openRow();
        const start = [...tool().assignment!];
        const m = start.indexOf(3);
        expect(pressToPick(starts[m]!)).toBe(true);
        releasePick({ click: true });
        expect(tool().order).toBe("hand");
        expect(tool().assignment![m]).toBe(0);
        expect(session()).toMatchObject({ hand: [0], mark: 1 });
        undoPick();
        expect(tool().assignment).toEqual(start);
    });

    it("a press on a start dragged to nowhere leaves the shape as it was", () => {
        const { starts } = openRow();
        const before = tool();
        expect(pressToPick(starts[0]!)).toBe(true);
        movePick({ x: 50, y: 600 });
        releasePick({ click: false });
        expect(usePickStore.getState().session).toBeNull();
        expect(tool()).toBe(before);
    });

    it("ends when the shape closes", () => {
        openRow();
        togglePicking();
        closeShapeTool();
        expect(usePickStore.getState().session).toBeNull();
    });

    it("keeps the earlier steps for the shape's undo once picking is done", () => {
        const { starts } = openRow();
        const m = tool().assignment!.indexOf(3);
        togglePicking();
        click(starts[m]!);
        stopPicking();
        expect(tool().assignment![m]).toBe(0);
        updateTool(undo);
        updateTool(undo);
        expect(tool().order).toBe("reverse");
    });
});
