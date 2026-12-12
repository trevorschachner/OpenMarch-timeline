import { describe, expect, it } from "vitest";
import { values } from "../library/guardFlag";

/**
 * The flag's Position cue ids, in the order `CUE_LIBRARY` lists them. Shows
 * store these ids: never rename or remove one. A new value is a new line
 * here and in `library/guardFlag.ts`, in the same place in both, and
 * touches no other family's file.
 */
const IDS = [
    "builtin:flag.set",
    "builtin:flag.port",
    "builtin:flag.dropSpin",
    "builtin:flag.toss1",
];

describe("the flag's cue values", () => {
    it("keep the same ids in the same order", () => {
        expect(values.map((v) => v.id)).toEqual(IDS);
    });
});
