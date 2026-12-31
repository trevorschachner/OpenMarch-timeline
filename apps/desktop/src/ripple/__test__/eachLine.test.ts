// @vitest-environment node
import { describe, expect, it } from "vitest";
import { groupsOf } from "@/timeline/moveRipple";
import { fromBothEnds } from "../bothEnds";
import { atOnceIn, eachIn, linesOf, linesRead } from "../eachLine";
import type { XY } from "../rippleLoop";

/** Performers `ids` in a row from `from`, `step` on from each other */
const row = (ids: number[], from: XY, step: XY): [number, XY][] =>
    ids.map((id, i) => [
        id,
        { x: from.x + i * step.x, y: from.y + i * step.y },
    ]);

const A = [1, 2, 3, 4, 5];
const B = [6, 7, 8];
/** A line across, and a shorter one down, well off to its right */
const TWO = new Map([
    ...row(A, { x: 0, y: 0 }, { x: 20, y: 0 }),
    ...row(B, { x: 200, y: 40 }, { x: 0, y: 30 }),
]);

describe("separate lines", () => {
    it("are told by the gap between them, however far apart each stands itself", () => {
        expect(linesOf(TWO)).toEqual([A, B]);
        // Ranks four steps apart, their performers two
        const ranks = new Map([
            ...row(A, { x: 0, y: 0 }, { x: 20, y: 0 }),
            ...row(B, { x: 0, y: 40 }, { x: 20, y: 0 }),
        ]);
        expect(linesOf(ranks)).toEqual([A, B]);
    });

    it("are read along a curve, whatever order they're in", () => {
        const arc = [3, 1, 4, 2, 5].map((i): [number, XY] => [
            i,
            {
                x: -100 * Math.cos((i * Math.PI) / 6),
                y: -100 * Math.sin((i * Math.PI) / 6),
            },
        ]);
        expect(
            linesOf(
                new Map([...arc, ...row(B, { x: 400, y: 0 }, { x: 20, y: 0 })]),
            ),
        ).toEqual([[1, 2, 3, 4, 5], B]);
    });

    it("aren't there in one line, a block, or a few who stand alone", () => {
        expect(
            linesOf(new Map(row(A, { x: 0, y: 0 }, { x: 20, y: 0 }))),
        ).toBeNull();
        const block = [0, 1, 2].flatMap((y) =>
            row(
                [1, 2, 3, 4].map((i) => y * 4 + i),
                { x: 0, y: y * 20 },
                { x: 20, y: 0 },
            ),
        );
        expect(linesOf(new Map(block))).toBeNull();
        expect(
            linesOf(
                new Map([
                    ...row(A, { x: 0, y: 0 }, { x: 20, y: 0 }),
                    [9, { x: 300, y: 0 }],
                ]),
            ),
        ).toBeNull();
        expect(linesOf(new Map())).toBeNull();
    });
});

describe("lines that go at once", () => {
    const LINES = [A, B];
    const single = (ids: readonly number[]) => ids.map((id) => [id]);

    it("take each line's turns from the whole ripple's, and a line in one turn goes along itself", () => {
        expect(atOnceIn(eachIn(LINES, single([...A, ...B])))).toEqual([
            [1, 6],
            [2, 7],
            [3, 8],
            [4],
            [5],
        ]);
        expect(eachIn(LINES, [[5, 4], [3], [2, 1], B])).toEqual([
            [[5, 4], [3], [2, 1]],
            [[6], [7], [8]],
        ]);
    });

    it("are read back from who leaves together, each from the end it goes from", () => {
        for (const size of [1, 2])
            for (const ends of [
                undefined,
                { meet: 0.5 },
                { meet: 0.5, outward: true },
            ]) {
                const lines = [single(A), single([...B].reverse())];
                const order = atOnceIn(
                    lines.map((l) => fromBothEnds(groupsOf(l, size), ends)),
                );
                const read = linesRead(LINES, order)!;
                expect(
                    atOnceIn(
                        read.lines.map((l) =>
                            fromBothEnds(groupsOf(l, read.together), read.ends),
                        ),
                    ).map((ids) => [...ids].sort()),
                ).toEqual(order.map((ids) => [...ids].sort()));
                expect(read.ends).toEqual(ends);
                if (!ends) {
                    expect(read.lines).toEqual(lines);
                    expect(read.together).toBe(size === 1 ? null : size);
                }
            }
    });

    it("aren't read in a ripple from line to line, nor where everyone goes at once", () => {
        expect(linesRead(LINES, single([...A, ...B]))).toBeNull();
        expect(linesRead(LINES, [[...A, ...B]])).toBeNull();
        // The second waits for the first two of the other
        expect(linesRead(LINES, [[1], [2], [3, 6], [4, 7], [5, 8]])).toBeNull();
    });

    it("keep an order that isn't along the line, as once shuffled", () => {
        const order = [[2, 6], [1, 7], [5, 8], [3], [4]];
        expect(linesRead(LINES, order)).toEqual({
            lines: [single([2, 1, 5, 3, 4]), single(B)],
            together: null,
        });
    });
});
