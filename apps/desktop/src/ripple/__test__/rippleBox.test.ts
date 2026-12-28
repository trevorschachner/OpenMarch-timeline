// @vitest-environment node
import { describe, expect, it } from "vitest";
import { groupsOf } from "@/timeline/moveRipple";
import {
    atLeast,
    boxBetween,
    boxRound,
    groupLines,
    handCounts,
    markerAt,
    markerIn,
    markerStops,
    reachedAt,
    sideAt,
    sweepFrom,
    sweepSteps,
    type BoxSide,
} from "../rippleBox";
import type { XY } from "../rippleLoop";

/** Four ranks of six, 20 apart both ways: ids 1–6 in front, 7–12 and so on */
const BLOCK = new Map(
    Array.from({ length: 24 }, (_, i): [number, XY] => [
        i + 1,
        { x: (i % 6) * 20, y: Math.floor(i / 6) * 20 },
    ]),
);
const BOX = boxRound([...BLOCK.values()], 15)!;
const steps = (side: BoxSide, at: ReadonlyMap<number, XY> = BLOCK) =>
    sweepSteps(sweepFrom(boxRound([...at.values()], 15)!, side), at, 5);

describe("the box", () => {
    it("goes between two corners drawn either way, and round performers", () => {
        const box = { left: 10, top: 5, right: 40, bottom: 30 };
        expect(boxBetween({ x: 40, y: 5 }, { x: 10, y: 30 })).toEqual(box);
        expect(BOX).toEqual({ left: -15, top: -15, right: 115, bottom: 75 });
        expect(boxRound([], 15)).toBeNull();
    });

    it("has some height when drawn straight along a line", () => {
        const flat = boxBetween({ x: 0, y: 50 }, { x: 100, y: 50 });
        expect(atLeast(flat, 20)).toEqual({
            left: 0,
            top: 40,
            right: 100,
            bottom: 60,
        });
    });

    it("is taken by a side, or by a corner where two meet", () => {
        const at = (x: number, y: number) => sideAt(BOX, { x, y }, 10);
        expect(at(-12, 30)).toBe("left");
        expect(at(118, 30)).toBe("right");
        expect(at(50, -20)).toBe("top");
        expect(at(50, 70)).toBe("bottom");
        expect(at(-10, -20)).toBe("topLeft");
        expect(at(112, 78)).toBe("bottomRight");
        expect(at(50, 30)).toBeNull();
        expect(at(-30, 30)).toBeNull();
    });
});

describe("a side pulled across", () => {
    it("starts at its side, and is all the way across at the other", () => {
        for (const [side, near, far] of [
            ["left", { x: -15, y: 0 }, { x: 115, y: 0 }],
            ["bottom", { x: 0, y: 75 }, { x: 0, y: -15 }],
            ["topLeft", { x: -15, y: -15 }, { x: 115, y: 75 }],
            ["bottomRight", { x: 115, y: 75 }, { x: -15, y: -15 }],
        ] as const) {
            const sweep = sweepFrom(BOX, side);
            expect(reachedAt(sweep, near)).toBeCloseTo(0);
            expect(reachedAt(sweep, far)).toBeCloseTo(sweep.length);
        }
    });

    it("hits a block file by file, or rank by rank", () => {
        expect(steps("left").map((s) => [...s].sort((a, b) => a - b))).toEqual(
            [1, 2, 3, 4, 5, 6].map((f) => [f, f + 6, f + 12, f + 18]),
        );
        expect(steps("bottom")[0]!.sort((a, b) => a - b)).toEqual([
            19, 20, 21, 22, 23, 24,
        ]);
        expect(steps("right")[0]).toContain(24);
    });

    it("hits a corner first, and the far corner last", () => {
        const slant = steps("topRight");
        expect(slant[0]).toEqual([6]);
        expect(slant.at(-1)).toEqual([19]);
    });

    it("keeps threes together the whole way through a block", () => {
        const threes = groupsOf(steps("left"), 3);
        expect(threes).toHaveLength(8);
        for (const [a, b, c] of threes) {
            // Each next to the one before: beside it, or where the next file begins
            for (const [p, q] of [
                [BLOCK.get(a!)!, BLOCK.get(b!)!],
                [BLOCK.get(b!)!, BLOCK.get(c!)!],
            ])
                expect(Math.hypot(p!.x - q!.x, p!.y - q!.y)).toBe(20);
        }
        expect(threes.flat().sort((a, b) => a - b)).toEqual([...BLOCK.keys()]);
    });

    it("draws its marker from edge to edge, on the slant from a corner", () => {
        const [a, b] = markerIn(BOX, sweepFrom(BOX, "left"), 30)!;
        expect([a.x, b.x]).toEqual([15, 15]);
        expect([a.y, b.y].sort((p, q) => p - q)).toEqual([-15, 75]);
        const sweep = sweepFrom(BOX, "topLeft");
        const [c, d] = markerIn(BOX, sweep, sweep.length / 2)!;
        const ends = [c, d].sort((p, q) => p.x - q.x);
        expect(ends[0]!.x).toBeCloseTo(-15);
        expect(ends[0]!.y).toBeCloseTo(75);
        expect(ends[1]!.x).toBeCloseTo(115);
        expect(ends[1]!.y).toBeCloseTo(-15);
        expect(markerIn(BOX, sweepFrom(BOX, "left"), 200)).toBeNull();
    });
});

describe("My hand", () => {
    const LINE = new Map(
        [0, 20, 40, 60].map((x, i): [number, XY] => [i + 1, { x, y: 0 }]),
    );
    const sweep = sweepFrom(boxRound([...LINE.values()], 20)!, "left");

    it("counts from the first hit, in whole counts", () => {
        const hits = new Map([
            [1, 1000],
            [2, 1600],
            [3, 1700],
            [4, 3510],
        ]);
        const counts = handCounts(
            sweep,
            LINE,
            { hits, at: 90, began: 600, ended: 3600 },
            500,
        );
        expect([...counts]).toEqual([
            [1, 0],
            [2, 1],
            [3, 1],
            [4, 5],
        ]);
    });

    it("goes on at the pace it had when let go early, over in 16 counts", () => {
        const drag = (ended: number) => ({
            hits: new Map([[1, 500]]),
            at: 30,
            began: 0,
            ended,
        });
        // 30 in 1500 ms: 20 in 1000 ms, so two counts apart
        expect([...handCounts(sweep, LINE, drag(1500), 500).values()]).toEqual([
            0, 3, 5, 7,
        ]);
        const slow = [...handCounts(sweep, LINE, drag(60_000), 500).values()];
        expect(slow[3]! - slow[1]!).toBeLessThanOrEqual(16);
    });
});

describe("the marker as the ripple plays", () => {
    const sweep = sweepFrom(BOX, "left");
    const leaves = (groups: readonly (readonly number[])[]) =>
        new Map(groups.flatMap((g, i) => g.map((id) => [id, 9 + i] as const)));

    it("is at each group as it leaves, in from the side and out at the other", () => {
        const stops = markerStops(sweep, BLOCK, leaves(steps("left")), 5)!;
        expect(stops.map((s) => s.at)).toEqual([15, 35, 55, 75, 95, 115]);
        expect(markerAt(stops, sweep.length, 7)).toBe(0);
        expect(markerAt(stops, sweep.length, 8.5)).toBe(7.5);
        expect(markerAt(stops, sweep.length, 10)).toBe(35);
        expect(markerAt(stops, sweep.length, 10.5)).toBe(45);
        expect(markerAt(stops, sweep.length, 20)).toBe(sweep.length);
    });

    it("goes over threes too, but not a shuffled order, or everyone at once", () => {
        const threes = groupsOf(steps("left"), 3);
        expect(markerStops(sweep, BLOCK, leaves(threes), 5)).not.toBeNull();
        expect(
            markerStops(sweep, BLOCK, leaves([...threes].reverse()), 5),
        ).toBeNull();
        expect(
            markerStops(sweep, BLOCK, leaves([[...BLOCK.keys()]]), 5),
        ).toBeNull();
    });
});

describe("the lines that join a group", () => {
    it("join neighbors, and nobody across the form", () => {
        expect(groupLines([[1, 7, 13]], BLOCK)).toHaveLength(2);
        expect(groupLines([[1, 24]], BLOCK)).toEqual([]);
        expect(groupLines([[1], [2]], BLOCK)).toEqual([]);
        expect(groupLines([], BLOCK)).toEqual([]);
    });
});
