import { describe, expect, it } from "vitest";
import {
    countOn,
    countSaid,
    countsSaid,
    gapWithin,
    nextGap,
    missedArrival,
    readRipple,
    ripplePages,
    rippleWindows,
    taughtCount,
    atATime,
    groupsOf,
    shuffleSteps,
} from "../moveRipple";

// Home, then three pages of 8 counts
const BOXES = [
    { start: 1, end: 9 },
    { start: 9, end: 17 },
    { start: 17, end: 25 },
];

describe("counts as they are taught", () => {
    it("leaves on 1 with the page, and arrives on 5 after moving 4", () => {
        const [first, second] = [
            ...rippleWindows([[7], [8]], {
                start: 9,
                gap: 1,
                counts: 4,
            }).values(),
        ];
        const said = (w: { start: number; end: number }) => [
            taughtCount(w.start, BOXES[1]!),
            taughtCount(w.end, BOXES[1]!),
        ];
        expect(said(first!)).toEqual([1, 5]);
        expect(said(second!)).toEqual([2, 6]);
    });

    it("starts at 1 on a page that starts with the show, though beat 0 has no length", () => {
        expect(taughtCount(1, { start: 0 })).toBe(1);
    });

    it("counts on the page a beat falls in, and goes on past the last", () => {
        expect([8, 9, 17, 25, 27].map((b) => countOn(b, BOXES))).toEqual([
            8, 1, 1, 9, 11,
        ]);
    });
});

describe("counts apart", () => {
    it("steps by halves up to one, then by counts, from wherever it is", () => {
        const ladder = (from: number, by: 1 | -1) => {
            const out = [];
            for (let g = from, i = 0; i < 5; i++)
                out.push((g = nextGap(g, by)));
            return out;
        };
        expect(ladder(0, 1)).toEqual([0.5, 1, 2, 3, 4]);
        expect(ladder(3, -1)).toEqual([2, 1, 0.5, 0, 0]);
        expect([nextGap(1 / 16, 1), nextGap(1 / 16, -1)]).toEqual([0.5, 0]);
        expect([nextGap(1.3, 1), nextGap(1.3, -1)]).toEqual([2, 1]);
        expect([nextGap(0.7, 1), nextGap(0.7, -1)]).toEqual([1, 0.5]);
    });

    it("are what gets everyone there within the counts in all", () => {
        // 65 one by one, 4 counts each, all there 8 counts after the first leaves
        const gap = gapWithin(8, { counts: 4, groups: 65 });
        expect(gap).toBe(1 / 16);
        const windows = [
            ...rippleWindows(
                Array.from({ length: 65 }, (_, i) => [i]),
                { start: 9, gap, counts: 4 },
            ).values(),
        ];
        expect(Math.max(...windows.map((w) => w.end))).toBe(17);
        expect(gapWithin(3, { counts: 4, groups: 5 })).toBe(0);
    });

    it("are said in halves, and roughly when they are small", () => {
        expect(
            [
                0,
                0.5,
                1,
                1.5,
                7.5,
                1 / 16,
                4 / 63,
                1 / 3,
                2 / 7,
                2 / 3,
                4 / 3,
            ].map(countsSaid),
        ).toEqual([
            "0",
            "½",
            "1",
            "1½",
            "7½",
            "1/16",
            "1/16",
            "1/3",
            "0.3",
            "0.7",
            "1.3",
        ]);
        expect([1, 1.5, 1.25, 12.5].map(countSaid)).toEqual([
            "1",
            "1&",
            "1",
            "12&",
        ]);
    });
});

describe("readRipple", () => {
    it.each([1 / 2, 1 / 3, 4 / 63, 4 / 3])(
        "reads %d counts apart back, though kept to the tick",
        (gap) => {
            const rows = [
                ...rippleWindows(
                    Array.from({ length: 64 }, (_, i) => [i]),
                    { start: 9, gap, counts: 4 },
                ),
            ].map(([marcherId, w]) => ({ marcherId, ...w }));
            const read = readRipple(rows)!;
            expect(read.gap).toBeCloseTo(gap, 4);
            expect(read.counts).toBe(4);
            expect(read.order).toHaveLength(64);
        },
    );

    it("reads the counts apart and each back from the rows", () => {
        const timing = { start: 9, gap: 2, counts: 5 };
        const windows = rippleWindows([[3], [1, 2]], timing);
        const rows = [...windows].map(([marcherId, w]) => ({
            marcherId,
            ...w,
        }));
        expect(readRipple(rows)).toMatchObject({
            ...timing,
            order: [[3], [1, 2]],
            end: 16,
        });
    });

    it.each([
        ["arrive", { 1: [9, 15], 2: [10, 15], 3: [11, 15] }],
        ["leave", { 1: [9, 13], 2: [9, 14], 3: [9, 15] }],
    ] as const)(
        "has them all %s together, the fewest counts moved as asked, and reads it back",
        (atOnce, counts) => {
            const timing = { start: 9, gap: 1, counts: 4, atOnce };
            const windows = rippleWindows([[1], [2], [3]], timing);
            expect(
                Object.fromEntries(
                    [...windows].map(([id, w]) => [id, [w.start, w.end]]),
                ),
            ).toEqual(counts);
            const rows = [...windows].map(([marcherId, w]) => ({
                marcherId,
                ...w,
            }));
            expect(readRipple(rows)).toMatchObject({
                ...timing,
                order: [[1], [2], [3]],
                end: 15,
            });
        },
    );

    it("reads nothing they do together where they do both, or neither", () => {
        const rows = (...ends: [number, number][]) =>
            ends.map(([start, end], marcherId) => ({ marcherId, start, end }));
        expect(readRipple(rows([9, 13], [9, 13]))!.atOnce).toBeUndefined();
        expect(readRipple(rows([9, 13], [10, 14]))!.atOnce).toBeUndefined();
    });

    it("has no one gap or length where they differ", () => {
        expect(
            readRipple([
                { marcherId: 1, start: 9, end: 13 },
                { marcherId: 2, start: 10, end: 14 },
                { marcherId: 3, start: 13, end: 18 },
            ]),
        ).toMatchObject({ gap: null, counts: null });
    });
});

describe("ripplePages", () => {
    const row = (
        timelineId: number,
        marcherId: number,
        start: number,
        end: number,
        whole = true,
    ) => ({ timelineId, marcherId, start, end, whole });
    const pages = (rows: ReturnType<typeof row>[]) => [
        ...ripplePages(rows, BOXES),
    ];

    it("keeps a ripple that runs mostly over the next page on its own", () => {
        // Page 3 has the page's own move, so the ripple finishing over it is page 2's
        expect(pages([row(5, 1, 15, 23), row(6, 1, 17, 25, false)])).toEqual([
            [5, 1],
        ]);
    });

    it("takes pages in order when ripples run into each other", () => {
        expect(pages([row(5, 1, 9, 19), row(6, 1, 19, 24)])).toEqual([
            [5, 1],
            [6, 2],
        ]);
    });

    it("stays on its page however late, when the same performers ripple on the next", () => {
        expect(pages([row(5, 1, 14, 18), row(6, 1, 17, 21)])).toEqual([
            [5, 1],
            [6, 2],
        ]);
        // On its own it's the next page's
        expect(pages([row(5, 1, 14, 18)])).toEqual([[5, 2]]);
        // Whatever performers they share, and whichever has the lower id
        expect(
            pages([row(6, 1, 14, 18), row(6, 2, 15, 19), row(5, 2, 18, 22)]),
        ).toEqual([
            [6, 1],
            [5, 2],
        ]);
    });

    it("isn't on a page with a move that starts there and goes on past its flag", () => {
        expect(pages([row(5, 1, 14, 18), row(6, 1, 17, 29, false)])).toEqual([
            [5, 1],
        ]);
    });

    it("isn't on a page with a move it runs into, wherever that starts there and however short", () => {
        for (const [start, end] of [
            [17, 20],
            [18, 25],
            [16, 29],
        ] as const)
            expect(
                pages([row(5, 1, 15, 19), row(6, 1, start, end, false)]),
            ).toEqual([[5, 1]]);
        // It ends within the ripple's counts, so it isn't where they go after it
        expect(
            pages([
                row(5, 1, 15, 22),
                row(5, 2, 16, 23),
                row(6, 2, 18, 20, false),
            ]),
        ).toEqual([[5, 2]]);
        // One that ends before it leaves is another move of theirs on the ripple's own page
        expect(pages([row(5, 1, 12, 19), row(6, 1, 9, 11, false)])).toEqual([
            [5, 1],
        ]);
    });

    it("is one page for everyone, whoever leaves on the flag or after it", () => {
        // Leaving on 1, 5, 9 and 13 of an 8 count page
        const rows = [0, 1, 2, 3].map((k) => row(5, k, 9 + 4 * k, 13 + 4 * k));
        expect(pages(rows)).toEqual([[5, 1]]);
        // The next page's own moves are theirs too
        expect(
            pages([
                ...rows,
                ...[0, 1, 2, 3].map((k) => row(6, k, 17, 25, false)),
            ]),
        ).toEqual([[5, 1]]);
    });

    it("is the page it leaves for when it starts a little before it", () => {
        expect(pages([row(5, 1, 15, 21), row(5, 2, 16, 22)])).toEqual([[5, 2]]);
    });

    it("is none past the last page", () => {
        expect(pages([row(5, 1, 25, 29)])).toEqual([]);
    });
});

describe("missedArrival", () => {
    const row = (
        timelineId: number,
        start: number,
        end: number,
        layer: number,
        whole = true,
    ) => ({ timelineId, marcherId: 1, start, end, layer, whole });
    const page3 = row(6, 17, 25, 0, false);

    it("is a ripple that ends with the next page's move or after it, over it", () => {
        for (const [end, missed] of [
            [24, false],
            [25, true],
            [28, true],
        ] as const)
            expect(
                missedArrival([row(5, 13, end, 1), page3], BOXES) !== null,
            ).toBe(missed);
        // Under it, the page's move is what they end on
        expect(missedArrival([row(5, 13, 25, 0), page3], BOXES)).toBeNull();
    });

    it("isn't a ripple that takes over from the one before it", () => {
        const rows = [row(5, 11, 19, 1), row(6, 17, 23, 0)];
        expect(missedArrival(rows, BOXES)).toBeNull();
        // Page 2's outlasts page 3's
        expect(
            missedArrival([row(5, 11, 24, 1), row(6, 17, 23, 0)], BOXES),
        ).toMatchObject({
            ripple: { timelineId: 5 },
            missed: { timelineId: 6 },
        });
    });

    it("isn't a ripple that leaves early for its page, over the page before's move", () => {
        const early = [row(4, 9, 17, 0, false), row(6, 15, 19, 1)];
        expect(missedArrival(early, BOXES)).toBeNull();
    });
});

describe("groups in a ripple", () => {
    const LINE = [[1], [2], [3], [4], [5]];

    it("takes them by twos, the last with whoever is left, or as they are", () => {
        expect(groupsOf(LINE, 2)).toEqual([[1, 2], [3, 4], [5]]);
        expect(groupsOf(LINE, 1)).toEqual(LINE);
        expect(groupsOf(LINE, 9)).toEqual([[1, 2, 3, 4, 5]]);
        expect(groupsOf([[1, 2], [3]], null)).toEqual([[1, 2], [3]]);
    });

    it("counts performers, whatever steps they are in", () => {
        const ranks = [
            [1, 2, 3, 4],
            [8, 7, 6, 5],
        ];
        expect(groupsOf(ranks, 3)).toEqual([
            [1, 2, 3],
            [4, 8, 7],
            [6, 5],
        ]);
    });

    it("says how many leave at a time, the last few aside", () => {
        expect(atATime(LINE)).toBe(1);
        expect(atATime(groupsOf(LINE, 2))).toBe(2);
        expect(atATime([[1, 2, 3]])).toBe(3);
        expect(atATime([[1], [2, 3]])).toBeNull();
        expect(atATime([[1, 2], [3], [4, 5]])).toBeNull();
        expect(atATime([])).toBeNull();
    });

    it("shuffles everyone, as many in each step as before", () => {
        const values = [0.1, 0.7, 0.3, 0.9, 0.5];
        const shuffled = shuffleSteps(
            [[1, 2], [3], [4, 5]],
            () => values.pop()!,
        );
        expect(shuffled.map((s) => s.length)).toEqual([2, 1, 2]);
        expect(shuffled.flat().sort()).toEqual([1, 2, 3, 4, 5]);
        expect(shuffled).not.toEqual([[1, 2], [3], [4, 5]]);
    });
});
