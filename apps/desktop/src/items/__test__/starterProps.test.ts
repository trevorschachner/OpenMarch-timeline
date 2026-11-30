import { expect, it } from "vitest";
import {
    newStarterProp,
    STARTER_PROPS,
    starterPropById,
} from "../starterProps";

const FT = 0.3048;

it("lists the block starters in panel order", () => {
    expect(STARTER_PROPS.map((s) => s.id)).toEqual([
        "box",
        "platform",
        "backPanel",
        "floorTarp",
        "roundPlatform",
        "column",
    ]);
});

it.each([
    ["box", "rectangle", "obstacle", 4, 4, 4],
    ["platform", "rectangle", "platform", 8, 4, 2],
    ["backPanel", "rectangle", "obstacle", 8, 4 / 12, 10],
    ["floorTarp", "rectangle", "floor", 40, 30, 0],
    ["roundPlatform", "circle", "platform", 6, 6, 2],
    ["column", "circle", "obstacle", 2, 2, 8],
] as const)(
    "%s is a %s %s of %d × %d ft, %d ft tall",
    (id, outline, surface, width, depth, height) => {
        const starter = starterPropById(id)!;
        expect(starter.outlineType).toBe(outline);
        expect(starter.surfaceType).toBe(surface);
        expect(starter.size.width).toBeCloseTo(width * FT, 6);
        expect(starter.size.depth).toBeCloseTo(depth * FT, 6);
        expect(starter.size.height).toBeCloseTo(height * FT, 6);
    },
);

it("names every starter with its own key", () => {
    for (const starter of STARTER_PROPS)
        expect(starter.nameKey).toBe(`props.starters.${starter.id}`);
});

it("makes an ordinary prop", () => {
    const starter = starterPropById("platform")!;
    expect(
        newStarterProp({
            starter,
            name: "Platform 1",
            home: [100, 200],
            beatId: 7,
        }),
    ).toEqual({
        kind: "prop",
        name: "Platform 1",
        surfaceType: "platform",
        home: [100, 200],
        beatId: 7,
        geometry: { outlineType: "rectangle", ...starter.size, rotation: 0 },
    });
});

it("returns nothing for an unknown id", () => {
    expect(starterPropById("frontScreen")).toBeUndefined();
    expect(starterPropById(undefined)).toBeUndefined();
});
