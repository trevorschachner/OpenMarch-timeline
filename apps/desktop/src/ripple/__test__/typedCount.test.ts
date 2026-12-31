import { expect, it } from "vitest";
import { typedCount } from "../RippleOverlay";

it("reads a count typed with or without a half", () => {
    expect(
        ["8", " 12 ", "½", "1½", "1/2", "1 1/2", "0.5", "1,5"].map(typedCount),
    ).toEqual([8, 12, 0.5, 1.5, 0.5, 1.5, 0.5, 1.5]);
    expect(["", "–", "eight", "1/16", "-3"].map(typedCount)).toEqual([
        null,
        null,
        null,
        null,
        null,
    ]);
});
