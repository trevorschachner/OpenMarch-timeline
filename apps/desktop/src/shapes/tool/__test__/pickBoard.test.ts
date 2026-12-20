import { describe, expect, it } from "vitest";
import {
    advance,
    changedPairs,
    drop,
    freshBoard,
    markAt,
    match,
    slide,
    stepMark,
    trade,
    type PickBoard,
} from "../pickBoard";

/**
 * Picking who goes where by hand, the board (09-who-goes-where.md, 2026-12-05): who trades with
 * whom, the slide, and where the mark goes.
 */

/** Five marchers on five spots, marcher i on spot i, unless `assignment` says otherwise */
const board = (over: Partial<PickBoard> = {}): PickBoard => ({
    ...freshBoard([0, 1, 2, 3, 4], 5),
    ...over,
});

describe("a fresh board", () => {
    it("marks the first spot, going up, with nothing set by hand", () => {
        expect(freshBoard([2, 0, 1], 3)).toEqual({
            assignment: [2, 0, 1],
            hand: [],
            mark: 0,
            dir: 1,
            clicks: [],
        });
    });

    it("has no mark with no spots", () => {
        expect(freshBoard([], 0).mark).toBeNull();
    });
});

describe("a trade", () => {
    it("gives the marcher the spot, and whoever stood there the marcher's old one", () => {
        const after = trade(board(), 3, 0);
        expect(after.assignment).toEqual([3, 1, 2, 0, 4]);
        expect(after.hand).toEqual([0]);
    });

    it("takes the by-hand mark off the spot the bumped marcher lands on", () => {
        // Spot 3 was set by hand for marcher 3; marcher 3 now leaves it for spot 0
        const after = trade(board({ hand: [3] }), 3, 0);
        expect(after.assignment).toEqual([3, 1, 2, 0, 4]);
        expect(after.hand).toEqual([0]);
    });

    it("on the spot they already hold only marks it by hand", () => {
        const after = trade(board(), 2, 2);
        expect(after.assignment).toEqual([0, 1, 2, 3, 4]);
        expect(after.hand).toEqual([2]);
    });

    it("into a hole leaves the old spot a hole", () => {
        // Three marchers on five spots: 1 and 3 are holes
        const holes = { ...freshBoard([0, 2, 4], 5) };
        const after = trade(holes, 0, 3);
        expect(after.assignment).toEqual([3, 2, 4]);
        expect(after.hand).toEqual([3]);
    });
});

describe("a slide", () => {
    it("moves everyone between over one spot towards the one left", () => {
        // Marcher 0 to spot 3: 1, 2 and 3 each move down one
        const after = slide(board(), 0, 3, 5);
        expect(after.assignment).toEqual([3, 0, 1, 2, 4]);
        expect(after.hand).toEqual([3]);
    });

    it("works downwards too", () => {
        const after = slide(board(), 4, 1, 5);
        expect(after.assignment).toEqual([0, 2, 3, 4, 1]);
        expect(after.hand).toEqual([1]);
    });

    it("carries the by-hand marks along with the marchers who slide", () => {
        // Spots 2 and 4 are by hand; marcher 0 slides to 3, so 2's mark moves to 1
        const after = slide(board({ hand: [2, 4] }), 0, 3, 5);
        expect(after.hand).toEqual([1, 3, 4]);
    });

    it("slides a hole with the marchers", () => {
        // Spot 1 is a hole
        const after = slide(freshBoard([0, 2, 3], 4), 0, 3, 4);
        // The hole moves to 0, marcher 1 to 1, marcher 2 to 2, marcher 0 to 3
        expect(after.assignment).toEqual([3, 1, 2]);
    });

    it("does nothing onto the spot they hold", () => {
        const start = board();
        expect(slide(start, 2, 2, 5)).toBe(start);
    });
});

describe("the mark going on", () => {
    it("takes the next spot not set by hand the way it was going", () => {
        expect(advance(board({ mark: 1, hand: [1, 2] }), 5).mark).toBe(3);
        expect(advance(board({ mark: 3, dir: -1, hand: [2, 3] }), 5).mark).toBe(
            1,
        );
    });

    it("goes back to the first such spot when none is left that way", () => {
        expect(advance(board({ mark: 4, hand: [3, 4] }), 5).mark).toBe(0);
        expect(advance(board({ mark: 0, dir: -1, hand: [0] }), 5).mark).toBe(1);
    });

    it("is gone once every spot is set by hand", () => {
        expect(
            advance(board({ mark: 2, hand: [0, 1, 2, 3, 4] }), 5).mark,
        ).toBeNull();
    });
});

describe("a click on a marcher", () => {
    it("gives them the marked spot, adds them to the run and moves the mark on", () => {
        const after = match(board(), 3, 5);
        expect(after.assignment).toEqual([3, 1, 2, 0, 4]);
        expect(after.hand).toEqual([0]);
        expect(after.mark).toBe(1);
        expect(after.clicks).toEqual([3]);
    });

    it("goes down the spots after the mark was moved down", () => {
        const start = markAt(markAt(board(), 4), 3);
        expect(start.dir).toBe(-1);
        const after = match(start, 0, 5);
        expect(after.assignment[0]).toBe(3);
        expect(after.mark).toBe(2);
    });

    it("does nothing with no mark", () => {
        const start = board({ mark: null });
        expect(match(start, 1, 5)).toBe(start);
    });
});

describe("a drag onto a spot", () => {
    it("trades, ends the run of clicks and leaves the mark where it was", () => {
        const after = drop(board({ mark: 2, clicks: [4, 3] }), 0, 4, false, 5);
        expect(after.assignment).toEqual([4, 1, 2, 3, 0]);
        expect(after.hand).toEqual([4]);
        expect(after.mark).toBe(2);
        expect(after.clicks).toEqual([]);
    });

    it("moves the mark on when it was on the spot dropped on", () => {
        const after = drop(board({ mark: 4 }), 0, 4, false, 5);
        expect(after.mark).toBe(0);
    });

    it("slides with Shift", () => {
        const after = drop(board(), 0, 2, true, 5);
        expect(after.assignment).toEqual([2, 0, 1, 3, 4]);
    });

    it("changes nothing onto the spot they hold", () => {
        const start = board();
        expect(drop(start, 1, 1, false, 5)).toBe(start);
    });
});

describe("moving the mark", () => {
    it("a click on a spot marks it, going on the way it moved", () => {
        expect(markAt(board({ mark: 1 }), 3)).toMatchObject({
            mark: 3,
            dir: 1,
        });
        expect(markAt(board({ mark: 3 }), 1)).toMatchObject({
            mark: 1,
            dir: -1,
        });
    });

    it("the arrows move it one spot and set its way, stopping at the ends", () => {
        expect(stepMark(board({ mark: 1 }), 1, 5)).toMatchObject({
            mark: 2,
            dir: 1,
        });
        expect(stepMark(board({ mark: 1 }), -1, 5)).toMatchObject({
            mark: 0,
            dir: -1,
        });
        expect(stepMark(board({ mark: 0 }), -1, 5)).toMatchObject({
            mark: 0,
            dir: -1,
        });
        expect(stepMark(board({ mark: 4 }), 1, 5).mark).toBe(4);
    });

    it("the arrows onto a spot set by hand still land there", () => {
        expect(stepMark(board({ mark: 1, hand: [2] }), 1, 5).mark).toBe(2);
    });

    it("with no mark, the arrows start from an end", () => {
        expect(stepMark(board({ mark: null }), 1, 5).mark).toBe(0);
        expect(stepMark(board({ mark: null }), -1, 5).mark).toBe(4);
    });
});

describe("what changed", () => {
    it("is each marcher on another spot than before, with the new spot", () => {
        expect(changedPairs([0, 1, 2, 3], [3, 1, 2, 0])).toEqual([
            [0, 3],
            [3, 0],
        ]);
        expect(changedPairs([0, 1], [0, 1])).toEqual([]);
    });
});
