import { describe, expect, it } from "vitest";
import { drawnCounts, drawnThrough, reversedWindows } from "../rippleOrder";

describe("the order drawn through performers", () => {
    const order = [1, 2, 3, 4, 5, 6];

    it("starts over at the first, with those not passed after in the order they had", () => {
        expect(drawnThrough(order, [4, 2, 6], false)).toEqual([
            4, 2, 6, 1, 3, 5,
        ]);
        expect(drawnThrough([], [4, 2, 6], false)).toEqual([4, 2, 6]);
    });

    it("is taken up at the first in one already kept: those ahead stay ahead", () => {
        expect(drawnThrough(order, [3, 6, 5, 4], true)).toEqual([
            1, 2, 3, 6, 5, 4,
        ]);
        // One ahead that is passed comes along
        expect(drawnThrough(order, [3, 1, 5], true)).toEqual([
            2, 3, 1, 5, 4, 6,
        ]);
        expect(drawnThrough(order, [1, 6], true)).toEqual([1, 6, 2, 3, 4, 5]);
    });
});

describe("the counts of an order drawn by hand", () => {
    const hits = new Map([
        [3, 1000],
        [1, 1600],
        [2, 3000],
    ]);

    it("are the time since the first, and one apart for those not passed", () => {
        expect([...drawnCounts([3, 1, 2, 4, 5], hits, 500, new Map())]).toEqual(
            [
                [3, 0],
                [1, 1],
                [2, 4],
                [4, 5],
                [5, 6],
            ],
        );
    });

    it("go on from the count the first had, and leave those ahead alone", () => {
        const before = new Map([
            [9, 0],
            [3, 2],
        ]);
        expect([...drawnCounts([9, 3, 1, 2], hits, 500, before)]).toEqual([
            [9, 0],
            [3, 2],
            [1, 3],
            [2, 6],
        ]);
    });
});

describe("a ripple turned round", () => {
    it("starts on the same count, uneven the other way, each as long as before", () => {
        const turned = reversedWindows(
            new Map([
                [1, { start: 9, end: 13 }],
                [2, { start: 10, end: 14 }],
                [3, { start: 14, end: 20 }],
            ]),
        );
        expect(Object.fromEntries(turned)).toEqual({
            1: { start: 14, end: 18 },
            2: { start: 13, end: 17 },
            3: { start: 9, end: 15 },
        });
        expect(reversedWindows(turned).get(2)).toEqual({ start: 10, end: 14 });
    });
});
