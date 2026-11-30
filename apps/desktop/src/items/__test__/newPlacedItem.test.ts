import { expect, it } from "vitest";
import { newPlacedItem } from "../newPlacedItem";
import { newImportedProp } from "../newImportedProp";
import { newStarterProp, starterPropById } from "../starterProps";
import type { DrawnOutline } from "../itemOutlines";

const outline: DrawnOutline = {
    outlineType: "rectangle",
    centerX: 300,
    centerY: 400,
    widthPixels: 1,
    depthPixels: 1,
    rotation: 0,
};
const platform = starterPropById("platform")!;
const placingPlatform = {
    kind: "starter",
    starter: platform,
    baseName: "Platform",
} as const;

it("makes a starter's prop where it was clicked, numbered after the last one", () => {
    expect(
        newPlacedItem({
            placing: placingPlatform,
            outline,
            names: ["Platform 1", "Riser", null],
            beatId: 7,
        }),
    ).toEqual(
        newStarterProp({
            starter: platform,
            name: "Platform 2",
            home: [300, 400],
            beatId: 7,
        }),
    );
});

it.each([
    [[], "Platform 1"],
    [["Platform 3"], "Platform 4"],
    [["Stage left", "Box 2"], "Platform 1"],
])("with props named %j the next starter is %s", (names, expected) => {
    expect(
        newPlacedItem({ placing: placingPlatform, outline, names, beatId: 1 })
            .name,
    ).toBe(expected);
});

it("takes the starter's size and outline, not the stamp's", () => {
    const round = starterPropById("roundPlatform")!;
    const item = newPlacedItem({
        placing: {
            kind: "starter",
            starter: round,
            baseName: "Round platform",
        },
        outline: { ...outline, outlineType: "circle", rotation: 45 },
        names: [],
        beatId: 1,
    });
    expect(item.geometry).toEqual({
        outlineType: "circle",
        ...round.size,
        rotation: 0,
    });
    expect(item.model).toBeUndefined();
});

it("still makes an imported model's prop", () => {
    const footprint = { width: 1.2, depth: 0.8, height: 0.9 };
    expect(
        newPlacedItem({
            placing: {
                kind: "model",
                modelValue: "library:a@b",
                footprint,
                baseName: "Chair",
            },
            outline: { ...outline, rotation: 90 },
            names: ["Chair 1"],
            beatId: 2,
        }),
    ).toEqual(
        newImportedProp({
            modelValue: "library:a@b",
            footprint,
            name: "Chair 2",
            home: [300, 400],
            beatId: 2,
            rotation: 90,
        }),
    );
});
