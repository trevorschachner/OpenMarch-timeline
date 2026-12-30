import { describe, expect, it } from "vitest";
import { reversedWindows } from "../rippleOrder";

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
