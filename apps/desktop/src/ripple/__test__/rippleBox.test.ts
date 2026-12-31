// @vitest-environment node
import { describe, expect, it } from "vitest";
import { groupsOf } from "@/timeline/moveRipple";
import {
    atLeast,
    boxBetween,
    boxRound,
    groupLines,
    inBox,
    knobOf,
    levelOf,
    markerAt,
    markerIn,
    markerStops,
    middleOf,
    pulledAt,
    reachedAt,
    ringFrom,
    runsThrough,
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
        const [[a, b] = []] = markerIn(BOX, sweepFrom(BOX, "left"), 30);
        expect([a!.x, b!.x]).toEqual([15, 15]);
        expect([a!.y, b!.y].sort((p, q) => p - q)).toEqual([-15, 75]);
        const sweep = sweepFrom(BOX, "topLeft");
        const [[c, d] = []] = markerIn(BOX, sweep, sweep.length / 2);
        const ends = [c!, d!].sort((p, q) => p.x - q.x);
        expect(ends[0]!.x).toBeCloseTo(-15);
        expect(ends[0]!.y).toBeCloseTo(75);
        expect(ends[1]!.x).toBeCloseTo(115);
        expect(ends[1]!.y).toBeCloseTo(-15);
        expect(markerIn(BOX, sweepFrom(BOX, "left"), 200)).toEqual([]);
    });
});

describe("a box turned", () => {
    const quarter = Math.PI / 4;
    const box = boxRound([...BLOCK.values()], 0, quarter)!;

    it("goes round the same performers, with its sides and knob turned too", () => {
        for (const p of BLOCK.values())
            expect(inBox(atLeast(box, 0.001), p)).toBe(true);
        const middle = middleOf(box);
        const { stem, at } = knobOf(box, 30);
        // Straight up, turned 45° clockwise: up and to the right
        expect(at.x - stem.x).toBeCloseTo(30 * Math.SQRT1_2);
        expect(at.y - stem.y).toBeCloseTo(-30 * Math.SQRT1_2);
        expect(stem.x - middle.x).toBeCloseTo(middle.y - stem.y);
        expect(sideAt(box, stem, 2)).toBe("top");
        expect(sideAt(box, middle, 2)).toBeNull();
    });

    it("sends them off on the slant its side is on", () => {
        const steps = sweepSteps(sweepFrom(box, "top"), BLOCK, 1);
        // From the back right: 45° ranks, the corner first
        expect(steps[0]).toEqual([6]);
        expect([...steps[1]!].sort((a, b) => a - b)).toEqual([5, 12]);
        expect(steps.at(-1)).toEqual([19]);
    });

    it("keeps its marker inside it", () => {
        const sweep = sweepFrom(box, "left");
        const lines = markerIn(box, sweep, sweep.length / 3);
        expect(lines).toHaveLength(1);
        for (const p of lines[0]!)
            expect(inBox(atLeast(box, 1000), p)).toBe(true);
        const [a, b] = lines[0]!;
        expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeCloseTo(
            box.bottom - box.top,
        );
    });
});

describe("a shape drawn by hand", () => {
    /** An arrow pointing left: its near edge from the left is a V */
    const ARROW: XY[] = [
        { x: -40, y: 30 },
        { x: 0, y: -10 },
        { x: 110, y: -10 },
        { x: 110, y: 70 },
        { x: 0, y: 70 },
    ];
    const box = boxRound(ARROW, 0)!;
    const sweep = sweepFrom(box, "left", ARROW);

    it("sends them off along its own edge: the middle ranks before the outer ones", () => {
        const steps = sweepSteps(sweep, BLOCK, 1);
        const step = (id: number) => steps.findIndex((s) => s.includes(id));
        // The edge meets the outer ranks further on, so it reaches their first file sooner
        expect(step(1)).toBeLessThan(step(7));
        expect(step(1)).toBe(step(19));
        expect(step(7)).toBe(step(13));
        // From the flat side it is a box again
        expect(
            sweepSteps(sweepFrom(box, "right", ARROW), BLOCK, 1),
        ).toHaveLength(6);
    });

    it("is hit from its edge on, and is all the way across at its far edge", () => {
        expect(reachedAt(sweep, { x: -40, y: 30 })).toBeCloseTo(0);
        expect(reachedAt(sweep, { x: 0, y: 70 })).toBeCloseTo(0);
        expect(sweep.length).toBeCloseTo(150);
    });

    it("draws as much of its edge as is still inside it", () => {
        const tall = (lines: (readonly XY[])[]) => lines.flat().map((p) => p.y);
        expect(Math.min(...tall(markerIn(box, sweep, 0)))).toBeCloseTo(-10);
        const late = tall(markerIn(box, sweep, 130));
        expect(Math.min(...late)).toBeGreaterThan(5);
        expect(Math.max(...late)).toBeLessThan(55);
        expect(markerIn(box, sweep, 200)).toEqual([]);
    });

    it("sweeps the notch of a shape with a gap in it in two", () => {
        const u: XY[] = [
            { x: 0, y: 0 },
            { x: 60, y: 0 },
            { x: 60, y: 20 },
            { x: 20, y: 20 },
            { x: 20, y: 40 },
            { x: 60, y: 40 },
            { x: 60, y: 60 },
            { x: 0, y: 60 },
        ];
        expect(
            markerIn(
                boxRound(u, 0)!,
                sweepFrom(boxRound(u, 0)!, "left", u),
                40,
            ),
        ).toHaveLength(2);
    });
});

describe("whether a line can be followed through an order", () => {
    it("can along a line, and file by file back and forth, not at random", () => {
        const steps = sweepSteps(
            sweepFrom(boxRound([...BLOCK.values()], 0)!, "left"),
            BLOCK,
            1,
        );
        expect(runsThrough(steps.flat(), BLOCK)).toBe(true);
        expect(runsThrough([1, 24, 3, 20, 6, 13, 2, 23], BLOCK)).toBe(false);
        expect(runsThrough([1], BLOCK)).toBe(false);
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
        // One of two that meet stays there, and one that goes out starts there
        expect(markerAt(stops, sweep.length, 20, "last")).toBe(115);
        expect(markerAt(stops, sweep.length, 7, "first")).toBe(15);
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

describe("a ring out from a point", () => {
    /** Who leaves with which ring, rank by rank */
    const rings = (center: XY, round: "out" | "in" = "out") => {
        const shape = { box: BOX, at: BLOCK, center };
        const steps = sweepSteps(
            ringFrom(center, BLOCK, round),
            BLOCK,
            levelOf(shape, 5),
        );
        return Array.from({ length: 4 }, (_, rank) =>
            Array.from({ length: 6 }, (_, file) =>
                steps.findIndex((ids) => ids.includes(rank * 6 + file + 1)),
            ).join(""),
        );
    };

    it("goes through a block ring by ring, from one of them or from between them", () => {
        expect(rings({ x: 40, y: 20 })).toEqual([
            "211123",
            "210123",
            "211123",
            "322234",
        ]);
        expect(rings({ x: 50, y: 30 })).toEqual([
            "211112",
            "210012",
            "210012",
            "211112",
        ]);
    });

    it("closes in from the outside the other way", () => {
        const sweep = ringFrom({ x: 50, y: 30 }, BLOCK, "in");
        expect(rings({ x: 50, y: 30 }, "in")[1]).toMatch(/^(\d)\d(\d)\2\d\1$/);
        expect(reachedAt(sweep, { x: 50, y: 30 })).toBe(sweep.length);
        // Past everyone at first, and gone at the middle
        const [ring] = markerIn(BOX, sweep, 0);
        for (const p of ring!)
            expect(Math.hypot(p.x - 50, p.y - 30)).toBeCloseTo(sweep.length);
        expect(markerIn(BOX, sweep, sweep.length)).toEqual([]);
    });

    it("grows with the pointer whichever way it goes, and passes everyone", () => {
        const sweep = ringFrom({ x: 40, y: 20 }, BLOCK);
        expect(pulledAt(sweep, { x: 40, y: 50 })).toBe(30);
        expect(pulledAt(sweep, { x: 10, y: 20 })).toBe(30);
        for (const p of BLOCK.values())
            expect(reachedAt(sweep, p)).toBeLessThan(sweep.length);
    });

    it("sends those in a line off both ways from where it starts", () => {
        const line = new Map(
            [0, 1, 2, 3, 4].map((i): [number, XY] => [
                i + 1,
                { x: i * 20, y: 0 },
            ]),
        );
        const center = { x: 40, y: 0 };
        expect(
            sweepSteps(
                ringFrom(center, line),
                line,
                levelOf({ box: BOX, at: line, center }, 5),
            ).map((ids) => [...ids].sort()),
        ).toEqual([[3], [2, 4], [1, 5]]);
    });
});
