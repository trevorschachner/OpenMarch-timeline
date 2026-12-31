// cspell:ignore lrlrlrlr lrlrlrllrl rlrl lllllrlr
import { describe, expect, it } from "vitest";
import { betweenCounts, stepOffFeet, stepTimes, withFoot } from "../footwork";

const never = () => false;
const always = () => true;
const initials = (feet: readonly string[]) => feet.map((f) => f[0]).join("");

describe("the foot each count steps off on", () => {
    it("is left on a set's odd counts and right on its even ones", () => {
        // count 2 right, count 4 right, count 7 left
        expect(initials(stepOffFeet(8, [0], "left"))).toBe("lrlrlrlr");
    });

    it("starts over with each set, whatever the last one's length", () => {
        expect(initials(stepOffFeet(10, [0, 7], "left"))).toBe("lrlrlrllrl");
    });

    it("swaps for a show that steps off on the right", () => {
        expect(initials(stepOffFeet(4, [0], "right"))).toBe("rlrl");
    });

    it("is one foot through a quick ripple's walk", () => {
        const feet = stepOffFeet(8, [0], "left");
        expect(
            initials(withFoot(feet, [{ start: 1.5, end: 4.5 }], "left")),
        ).toBe("lllllrlr");
    });
});

describe("a walk between the counts", () => {
    it("is one leaving or arriving partway through a count", () => {
        expect(betweenCounts({ start: 1, end: 9 })).toBe(false);
        expect(betweenCounts({ start: 1 + 1e-7, end: 9 })).toBe(false);
        expect(betweenCounts({ start: 1.5, end: 9 })).toBe(true);
        expect(betweenCounts({ start: 1, end: 8.75 })).toBe(true);
    });
});

describe("the steps of a walk between the counts", () => {
    it("fall on the and all the way when it leaves and arrives there", () => {
        const { t, rate } = stepTimes(
            8,
            [{ start: 1.5, end: 5.5 }],
            never,
            never,
        );
        // stands, walks four whole steps, closes over a whole count
        expect(t).toEqual([0, 1, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7, 8]);
        expect(rate.slice(2, 6)).toEqual([1, 1, 1, 1]);
        expect(rate[6]).toBe(1);
    });

    it("are even, near a count each, when it isn't a whole number long", () => {
        const { t, rate } = stepTimes(
            8,
            [{ start: 0.5, end: 8 }],
            never,
            never,
        );
        expect(t).toHaveLength(10);
        expect(new Set(rate.slice(1)).size).toBe(1);
        expect(rate[1]).toBeCloseTo(8 / 7.5);
        expect(t.at(-1)).toBe(8);
    });

    it("walk on without a stand too short to close for", () => {
        // marching to count 2, leaving again on its and
        const { t } = stepTimes(
            8,
            [{ start: 2.5, end: 6.5 }],
            (k) => k < 2 || k >= 7,
            never,
        );
        expect(t).toEqual([0, 1, 2, 3.5, 4.5, 5.5, 6.5, 8]);
    });

    it("mark time without a hurried step on either side", () => {
        const { t } = stepTimes(
            10,
            [{ start: 2.25, end: 6.75 }],
            never,
            always,
        );
        expect(t[0]).toBe(0);
        expect(t[1]).toBe(1);
        expect(t[2]).toBe(2.25);
        expect(t.slice(-3)).toEqual([8, 9, 10]);
    });

    it("cover the show in order whatever the walks", () => {
        for (let i = 0; i < 400; i++) {
            const at = (n: number) => (((i * 37 + n * 101) % 97) / 97) * 7;
            const cuts = [at(1), at(2), at(3) + 7, at(4) + 7].sort(
                (a, b) => a - b,
            );
            const { t, rate } = stepTimes(
                16,
                [
                    { start: cuts[0]!, end: cuts[1]! },
                    { start: cuts[2]!, end: cuts[3]! },
                ],
                (k) => (i + k) % 3 === 0,
                (k) => (i + k) % 2 === 0,
            );
            expect(t[0]).toBe(0);
            expect(t.at(-1)).toBe(16);
            for (let s = 0; s < rate.length; s++) {
                expect(t[s + 1]! - t[s]!).toBeGreaterThan(0);
                expect(rate[s]! * (t[s + 1]! - t[s]!)).toBeCloseTo(1, 3);
            }
            // each walk's arrival is a step's landing
            for (const c of [cuts[1]!, cuts[3]!])
                expect(t.some((b) => Math.abs(b - c) < 1e-3)).toBe(true);
        }
    });
});
