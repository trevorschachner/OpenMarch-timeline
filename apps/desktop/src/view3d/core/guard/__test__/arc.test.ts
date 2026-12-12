// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    AIR_BUCKET_S,
    G,
    RISE_MAX,
    RISE_MIN,
    airBucket,
    arcPoint,
    riseFor,
} from "../arc";

describe("the toss arc", () => {
    it("rises by the time in the air: g t² / 8", () => {
        expect(riseFor(1.0)).toBeCloseTo(1.226, 3);
        expect(riseFor(0.5)).toBeCloseTo(0.307, 3);
        expect(riseFor(0.75)).toBeCloseTo((G * 0.75 ** 2) / 8, 9);
    });

    it("clamps the rise", () => {
        expect(riseFor(0.1)).toBe(RISE_MIN);
        expect(riseFor(4)).toBe(RISE_MAX);
    });

    it("rounds the time in the air to the bucket, never below one", () => {
        expect(airBucket(0.62)).toBe(0.5);
        expect(airBucket(0.05)).toBe(0.25);
        expect(airBucket(0)).toBe(AIR_BUCKET_S);
        expect(airBucket(1.4)).toBe(1.5);
    });

    it("caps the bucket where the rise is capped, so longer tosses share a row", () => {
        // the rise reaches its most at 2.21 s: the first bucket there is 2.25 s
        const top = airBucket(100);
        expect(top).toBe(2.25);
        expect(riseFor(top)).toBe(RISE_MAX);
        expect(riseFor(top - AIR_BUCKET_S)).toBeLessThan(RISE_MAX);
        for (const seconds of [2.2, 2.25, 2.4, 3, 7.5])
            expect(airBucket(seconds)).toBe(top);
        // under the cap nothing changes
        expect(airBucket(2.1)).toBe(2);
        expect(airBucket(1.9)).toBe(2);
    });

    it("carries the balance point from release to catch over the rise", () => {
        const release: [number, number, number] = [0, 1.3, 0.3];
        const caught: [number, number, number] = [0.2, 1.1, 0.4];
        expect(arcPoint(release, caught, 1, 0)).toEqual(release);
        expect(arcPoint(release, caught, 1, 1)).toEqual(caught);
        const mid = arcPoint(release, caught, 1, 0.5);
        expect(mid[0]).toBeCloseTo(0.1, 9);
        expect(mid[1]).toBeCloseTo(1.2 + 1, 9); // the line's middle plus the whole rise
        expect(mid[2]).toBeCloseTo(0.35, 9);
        // a quarter of the way it has three quarters of the rise
        expect(arcPoint(release, caught, 1, 0.25)[1]).toBeCloseTo(
            1.25 + 0.75,
            9,
        );
    });
});
