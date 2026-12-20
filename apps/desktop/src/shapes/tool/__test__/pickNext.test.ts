import { describe, expect, it } from "vitest";
import type { XY } from "../../types";
import { freshBoard, match, type PickBoard } from "../pickBoard";
import { formInterval, guessNext, guessRun } from "../pickNext";

/**
 * Picking who goes where by hand, the guess (09-who-goes-where.md, 2026-12-05): after two clicks
 * in a row, who carries the run on, for every spot left.
 */

const GAP = 10;
/** `cols` across and `rows` deep, row by row, `GAP` apart */
const block = (cols: number, rows: number): XY[] =>
    Array.from({ length: cols * rows }, (_, i) => ({
        x: (i % cols) * GAP,
        y: Math.floor(i / cols) * GAP,
    }));

/** Everyone on the spot the other way round, so a click always changes something */
const reversed = (n: number): PickBoard =>
    freshBoard(
        Array.from({ length: n }, (_, i) => n - 1 - i),
        n,
    );

const clicked = (board: PickBoard, marchers: number[], spots: number) =>
    marchers.reduce((b, m) => match(b, m, spots), board);

describe("the form's interval", () => {
    it("is the usual distance to the nearest neighbor", () => {
        expect(formInterval(block(5, 2))).toBe(GAP);
    });

    it("isn't thrown by one marcher standing far off", () => {
        expect(formInterval([...block(4, 1), { x: 500, y: 500 }])).toBe(GAP);
    });

    it("is 0 with fewer than two", () => {
        expect(formInterval([{ x: 1, y: 1 }])).toBe(0);
    });
});

describe("who's guessed next", () => {
    const starts = block(5, 1);

    it("is nobody before two marchers were clicked in a row", () => {
        const start = reversed(5);
        expect(guessNext(start, starts, GAP)).toBeNull();
        expect(guessNext(clicked(start, [0], 5), starts, GAP)).toBeNull();
    });

    it("is the one a step past the last two clicked", () => {
        expect(guessNext(clicked(reversed(5), [0, 1], 5), starts, GAP)).toBe(2);
        // The other way along the line
        expect(guessNext(clicked(reversed(5), [4, 3], 5), starts, GAP)).toBe(2);
    });

    it("skips a marcher already set by hand", () => {
        // 2 was clicked first, then 0 and 1: a step past 1 is 2, who's set, so 3
        expect(guessNext(clicked(reversed(5), [2, 0, 1], 5), starts, GAP)).toBe(
            3,
        );
    });

    it("stays beside the last one when the step was a jump across the form", () => {
        // 0 then 4: a step past 4 would aim far off the line; the nearest to 4 carries on
        expect(guessNext(clicked(reversed(5), [0, 4], 5), starts, GAP)).toBe(3);
    });

    it("of two as near, is the lower index", () => {
        // Three rows of three; 1 then 4 goes straight down the middle, and 7 is a step past 4
        const three = block(3, 3);
        const board = clicked(reversed(9), [1, 4], 9);
        expect(guessNext(board, three, GAP)).toBe(7);
        const after = match(board, 7, 9);
        // Past 7 there's nobody: 6 and 8 are as near to that point
        expect(guessNext(after, three, GAP)).toBe(6);
    });

    it("is nobody with no mark", () => {
        const board = { ...clicked(reversed(5), [0, 1], 5), mark: null };
        expect(guessNext(board, starts, GAP)).toBeNull();
    });
});

describe("the rest of the run", () => {
    it("is empty before two clicks", () => {
        const start = clicked(reversed(5), [0], 5);
        expect(guessRun(start, block(5, 1), 5)).toEqual({
            pairs: [],
            end: start,
        });
    });

    it("carries on down a line, each to the mark as it goes on", () => {
        const run = guessRun(clicked(reversed(5), [0, 1], 5), block(5, 1), 5);
        expect(run.pairs).toEqual([
            [2, 2],
            [3, 3],
            [4, 4],
        ]);
        expect(run.end.assignment).toEqual([0, 1, 2, 3, 4]);
        expect(run.end.hand).toEqual([0, 1, 2, 3, 4]);
        expect(run.end.mark).toBeNull();
    });

    it("turns at the end of a row onto the next one", () => {
        // Two rows of three: 0, 1 clicked; then 2, and from the row's end the nearest left
        const run = guessRun(clicked(reversed(6), [0, 1], 6), block(3, 2), 6);
        expect(run.pairs.map(([m]) => m)).toEqual([2, 5, 4, 3]);
        expect(run.pairs.map(([, slot]) => slot)).toEqual([2, 3, 4, 5]);
    });

    it("fills the spots downwards when the mark was going down", () => {
        let board = reversed(4);
        board = { ...board, mark: 3, dir: -1 };
        const run = guessRun(clicked(board, [0, 1], 4), block(4, 1), 4);
        expect(run.pairs).toEqual([
            [2, 1],
            [3, 0],
        ]);
    });
});
