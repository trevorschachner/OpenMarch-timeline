// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    alongSwipe,
    circledBy,
    nearestTo,
    straightened,
    swipedOver,
    swipeSteps,
    type XY,
} from "../rippleSwipe";

/** Eight performers in a line, two 10-unit steps apart, ids 1–8 left to right */
const LINE = new Map<number, XY>(
    Array.from({ length: 8 }, (_, i) => [i + 1, { x: i * 20, y: 100 }]),
);
const idsOf = (swipe: readonly XY[], at: ReadonlyMap<number, XY>) =>
    swipeSteps(swipe, at, 5).map((s) => s.ids);

describe("the Ripple swipe (UI-29)", () => {
    it("sends a line off in the direction of the swipe", () => {
        expect(
            idsOf(
                [
                    { x: -10, y: 130 },
                    { x: 160, y: 130 },
                ],
                LINE,
            ),
        ).toEqual([[1], [2], [3], [4], [5], [6], [7], [8]]);
        expect(
            idsOf(
                [
                    { x: 160, y: 90 },
                    { x: -10, y: 95 },
                ],
                LINE,
            ),
        ).toEqual([[8], [7], [6], [5], [4], [3], [2], [1]]);
    });

    it("a short flick in the middle orders the whole line", () => {
        expect(
            idsOf(
                [
                    { x: 90, y: 130 },
                    { x: 60, y: 130 },
                ],
                LINE,
            ),
        ).toEqual([[8], [7], [6], [5], [4], [3], [2], [1]]);
    });

    it("sends the ranks of a block off together", () => {
        const block = new Map<number, XY>();
        for (let file = 0; file < 3; file++)
            for (let rank = 0; rank < 2; rank++)
                block.set(file * 2 + rank + 1, { x: file * 20, y: rank * 20 });
        expect(
            idsOf(
                [
                    { x: 0, y: 10 },
                    { x: 40, y: 10 },
                ],
                block,
            ),
        ).toEqual([
            [1, 2],
            [3, 4],
            [5, 6],
        ]);
        // On the diagonal, the corner goes first
        expect(
            idsOf(
                [
                    { x: 0, y: 0 },
                    { x: 40, y: 40 },
                ],
                block,
            ),
        ).toEqual([[1], [2, 3], [4, 5], [6]]);
    });

    it("follows an arc drawn along the performers", () => {
        const arc = (angle: number, r = 100) => ({
            x: r * Math.cos(angle),
            y: r * Math.sin(angle),
        });
        const at = new Map<number, XY>(
            Array.from({ length: 7 }, (_, i) => [
                i + 1,
                arc((i * Math.PI) / 4),
            ]),
        );
        const swipe = Array.from({ length: 28 }, (_, i) =>
            arc((i * Math.PI) / 18, 104),
        );
        expect(idsOf(straightened(swipe, 5), at)).toEqual([
            [1],
            [2],
            [3],
            [4],
            [5],
            [6],
            [7],
        ]);
    });

    it("takes the wobble out of a straight swipe, and keeps a real turn", () => {
        const wobbly = Array.from({ length: 20 }, (_, i) => ({
            x: i * 10,
            y: i % 2 === 0 ? 0 : 3,
        }));
        expect(straightened(wobbly, 5)).toHaveLength(2);
        const turned = [
            { x: 0, y: 0 },
            { x: 50, y: 1 },
            { x: 100, y: 0 },
            { x: 100, y: 80 },
        ];
        expect(straightened(turned, 5)).toEqual([
            turned[0],
            turned[2],
            turned[3],
        ]);
    });

    it("counts on past its ends", () => {
        const swipe = [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
        ];
        expect(alongSwipe(swipe, { x: -7, y: 5 })).toBe(-7);
        expect(alongSwipe(swipe, { x: 4, y: 5 })).toBe(4);
        expect(alongSwipe(swipe, { x: 25, y: 5 })).toBe(25);
    });

    it("takes only the performers it passes when nobody is selected", () => {
        expect([
            ...swipedOver(
                [
                    { x: 30, y: 104 },
                    { x: 90, y: 104 },
                ],
                LINE,
                6,
            ).keys(),
        ]).toEqual([3, 4, 5]);
    });
});

describe("circledBy", () => {
    const REACH = 10;
    const loop = (
        cx: number,
        cy: number,
        rx: number,
        ry = rx,
        turn = 1,
    ): XY[] =>
        Array.from({ length: 41 }, (_, i) => {
            const a = (i / 40) * turn * 2 * Math.PI;
            return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry };
        });
    /** Performers 40 apart in a line */
    const LINE = new Map(
        Array.from({ length: 8 }, (_, i) => [i + 1, { x: i * 40, y: 0 }]),
    );
    /** Ten in a ring round the origin */
    const RING = new Map(
        loop(0, 0, 100)
            .filter((_, i) => i % 4 === 0)
            .slice(0, 10)
            .map((p, i) => [i + 1, p]),
    );

    it("takes those inside a loop, closed or nearly", () => {
        expect(circledBy(loop(60, 0, 45), LINE, REACH)).toEqual([2, 3]);
        expect(circledBy(loop(60, 0, 45, 45, 0.9), LINE, REACH)).toEqual([
            2, 3,
        ]);
        // Drawn tight, so its line passes by all of them and a neighbor
        expect(circledBy(loop(60, 0, 34, 12), LINE, REACH)).toEqual([2, 3]);
    });

    it("isn't a swipe, there and back, or a loop round nobody", () => {
        const across = [0, 80, 160, 280].map((x) => ({ x, y: 1 }));
        expect(circledBy(across, LINE, REACH)).toBeNull();
        expect(
            circledBy([...across, { x: 0, y: 2 }], new Map(), REACH),
        ).toBeNull();
        expect(circledBy(loop(60, 200, 45), LINE, REACH)).toBeNull();
    });

    it("isn't a swipe round a ring, just inside it or just outside", () => {
        for (const r of [96, 100, 104])
            expect(circledBy(loop(0, 0, r), RING, REACH)).toBeNull();
        // Well outside, it circles them all
        expect(circledBy(loop(0, 0, 130), RING, REACH)).toHaveLength(10);
    });

    it("is a swipe round a selected ring with others inside it", () => {
        const at = new Map([...RING, [50, { x: 0, y: 0 }]]);
        expect(
            circledBy(loop(0, 0, 104), at, REACH, [...RING.keys()]),
        ).toBeNull();
    });
});

describe("circling in a block", () => {
    /** Four ranks of eight, 20 apart both ways: ids 1–8, 9–16 and so on */
    const BLOCK = new Map(
        Array.from({ length: 32 }, (_, i): [number, XY] => [
            i + 1,
            { x: (i % 8) * 20, y: Math.floor(i / 8) * 20 },
        ]),
    );
    const box = (l: number, t: number, r: number, b: number): XY[] => [
        { x: l, y: t },
        { x: r, y: t },
        { x: r, y: b },
        { x: l, y: b },
        { x: l, y: t + 2 },
    ];
    const rank = (n: number) =>
        Array.from({ length: 8 }, (_, i) => n * 8 + i + 1);

    it("takes a rank, or two, beside the rank picked before", () => {
        expect(circledBy(box(-9, 9, 149, 31), BLOCK, 10, rank(0))).toEqual(
            rank(1),
        );
        expect(circledBy(box(-9, 9, 149, 51), BLOCK, 10, rank(0))).toEqual([
            ...rank(1),
            ...rank(2),
        ]);
        // Beside the one picked alone
        expect(circledBy(box(-9, -9, 72, 9), BLOCK, 10, [5])).toEqual([
            1, 2, 3, 4,
        ]);
    });

    it("isn't a swipe down one rank and back up the next", () => {
        const wobble = (i: number) => (i % 2 === 0 ? 2 : -2);
        const down = Array.from({ length: 15 }, (_, i) => ({
            x: i * 10,
            y: wobble(i),
        }));
        const back = down.map(({ x, y }) => ({ x: 140 - x, y: 20 - y }));
        const two = new Map([...BLOCK].slice(0, 16));
        expect(circledBy([...down, ...back], two, 10)).toBeNull();
        expect(circledBy([...down, ...back], BLOCK, 10)).toBeNull();
    });
});

describe("nearestTo", () => {
    it("is the nearest within reach", () => {
        const at = new Map([
            [1, { x: 0, y: 0 }],
            [2, { x: 10, y: 0 }],
        ]);
        expect(nearestTo({ x: 7, y: 0 }, at, 8)).toBe(2);
        expect(nearestTo({ x: 30, y: 0 }, at, 8)).toBeNull();
    });
});
