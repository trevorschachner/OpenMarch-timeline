import { describe, expect, it } from "vitest";
import { values } from "../library/guardRifle";

/**
 * The rifle's Position cue ids, in the order `CUE_LIBRARY` lists them. Shows
 * store these ids: never rename or remove one. A new value is a new line
 * here and in `library/guardRifle.ts`, in the same place in both, and
 * touches no other family's file.
 */
const IDS = [
    "builtin:rifle.portArms",
    "builtin:rifle.present",
    "builtin:rifle.dropSpin",
    "builtin:rifle.toss1",
    "builtin:rifle.toss2",
];

describe("the rifle's cue values", () => {
    it("keep the same ids in the same order", () => {
        expect(values.map((v) => v.id)).toEqual(IDS);
    });
});
