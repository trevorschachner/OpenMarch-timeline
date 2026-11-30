import { describe, expect, it } from "vitest";
import {
    depthForLean,
    formHeightAt,
    formProfile,
    leanDegrees,
    propFormOf,
    stairSteps,
} from "../propForm";

const IN = 0.0254;
const FT = 0.3048;

describe("propFormOf", () => {
    it("reads a known form on a rectangle Outline", () => {
        expect(propFormOf("ramp", "rectangle")).toBe("ramp");
        expect(propFormOf("stairs", "rectangle")).toBe("stairs");
    });
    it("is a block for no form, an unknown one, or another outline", () => {
        expect(propFormOf(null, "rectangle")).toBeNull();
        expect(propFormOf(undefined, "rectangle")).toBeNull();
        expect(propFormOf("quarter-pipe", "rectangle")).toBeNull();
        expect(propFormOf("ramp", "circle")).toBeNull();
        expect(propFormOf("stairs", "polygon")).toBeNull();
    });
});

describe("stairSteps", () => {
    it("is the fewest steps whose rise is 8 in or less", () => {
        expect(stairSteps(2 * FT)).toBe(3);
        expect(stairSteps(8 * IN)).toBe(1);
        expect(stairSteps(8.5 * IN)).toBe(2);
        expect(stairSteps(16 * IN)).toBe(2);
        expect(stairSteps(4 * FT)).toBe(6);
    });
    it("is one step for no height, and never more than 40", () => {
        expect(stairSteps(0)).toBe(1);
        expect(stairSteps(-1)).toBe(1);
        expect(stairSteps(100)).toBe(40);
    });
});

describe("formProfile", () => {
    it("is a wedge for a ramp: high at the back, down to the ground at the front", () => {
        expect(formProfile("ramp", 1)).toEqual([
            { y: -0.5, h: 0 },
            { y: -0.5, h: 1 },
            { y: 0.5, h: 0 },
        ]);
    });
    it("is steps for stairs: the top tread at full height at the back", () => {
        expect(formProfile("stairs", 2)).toEqual([
            { y: -0.5, h: 0 },
            { y: -0.5, h: 1 },
            { y: 0, h: 1 },
            { y: 0, h: 0.5 },
            { y: 0.5, h: 0.5 },
            { y: 0.5, h: 0 },
        ]);
        expect(formProfile("stairs", 3)).toHaveLength(8);
    });
});

describe("formHeightAt", () => {
    it("is all of a block's height everywhere", () => {
        expect(formHeightAt(null, 1, -0.5)).toBe(1);
        expect(formHeightAt(null, 1, 0.5)).toBe(1);
    });
    it("follows a ramp's slope from the back down to the front", () => {
        expect(formHeightAt("ramp", 1, -0.5)).toBe(1);
        expect(formHeightAt("ramp", 1, 0)).toBe(0.5);
        expect(formHeightAt("ramp", 1, 0.5)).toBe(0);
    });
    it("stays within the ramp past either end", () => {
        expect(formHeightAt("ramp", 1, -2)).toBe(1);
        expect(formHeightAt("ramp", 1, 2)).toBe(0);
    });
    it("meets each stair tread at its middle, and the top tread from there back", () => {
        // Three treads: middles at y = 1/3, 0 and -1/3, at a third, two thirds and all the height
        expect(formHeightAt("stairs", 3, 1 / 3)).toBeCloseTo(1 / 3, 9);
        expect(formHeightAt("stairs", 3, 0)).toBeCloseTo(2 / 3, 9);
        expect(formHeightAt("stairs", 3, -1 / 3)).toBeCloseTo(1, 9);
        expect(formHeightAt("stairs", 3, -0.5)).toBe(1);
        // Half a rise up at the front edge
        expect(formHeightAt("stairs", 3, 0.5)).toBeCloseTo(1 / 6, 9);
    });
});

describe("a leaning screen", () => {
    it("leans back by the angle its depth and height make", () => {
        expect(leanDegrees(1 * FT, 4 * FT)).toBeCloseTo(14.036, 3);
        expect(leanDegrees(1, 1)).toBeCloseTo(45, 9);
        expect(leanDegrees(1, 0)).toBe(90);
    });
    it("gives the depth for a lean, the other way", () => {
        expect(depthForLean(4 * FT, 14.036)).toBeCloseTo(1 * FT, 3);
        expect(depthForLean(2, 45)).toBeCloseTo(2, 9);
    });
});
