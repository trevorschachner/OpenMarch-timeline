import { describe, expect, it } from "vitest";
import { drawnCounts, reversedWindows } from "../rippleOrder";

describe("the counts of an order drawn by hand", () => {
    const hits = new Map([
        [3, 1000],
        [1, 1600],
        [2, 3000],
    ]);

    it("are the time since the first, and one apart for those not passed", () => {
        expect([...drawnCounts([3, 1, 2, 4, 5], hits, 500)]).toEqual([
            [3, 0],
            [1, 1],
            [2, 4],
            [4, 5],
            [5, 6],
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
