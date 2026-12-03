import { describe, expect, it } from "vitest";
import type { ShowAsset } from "@/db-functions/showAssets";
import {
    coverCrop,
    pictureFaceChoices,
    pictureFaceSize,
    pictureFacesOf,
    pictureNameOfFile,
    pictureOfAsset,
    pictureTypeOf,
    showPictures,
    storedPictureSize,
    takesPicture,
} from "../propPicture";

const HASH = "a".repeat(64);
const asset = (over: Partial<ShowAsset> = {}): ShowAsset => ({
    id: "panel-art",
    versionHash: HASH,
    kind: "picture",
    name: "Panel art",
    parts: { artwork: "b".repeat(64), thumbnail: "c".repeat(64) },
    sidecar: { type: "image/jpeg", width: 1600, height: 2000 },
    credits: {},
    createdAt: "2026-12-03",
    ...over,
});

describe("the show's pictures", () => {
    it("reads a picture asset", () => {
        expect(pictureOfAsset(asset())).toEqual({
            value: `library:panel-art@${HASH}`,
            name: "Panel art",
            artwork: "b".repeat(64),
            type: "image/jpeg",
            width: 1600,
            height: 2000,
            thumbnail: "c".repeat(64),
        });
    });

    it("leaves out other kinds and pictures it can't read", () => {
        expect(pictureOfAsset(asset({ kind: "flag" }))).toBeNull();
        expect(pictureOfAsset(asset({ parts: {} }))).toBeNull();
        expect(
            pictureOfAsset(
                asset({ sidecar: { type: "image/gif", width: 1, height: 1 } }),
            ),
        ).toBeNull();
        expect([
            ...showPictures([asset(), asset({ kind: "model" })]).keys(),
        ]).toEqual([`library:panel-art@${HASH}`]);
        expect(showPictures(undefined).size).toBe(0);
    });
});

describe("which props take a picture", () => {
    const prop = { kind: "prop", model: null, form: null };
    it("takes one on a rectangle block or ramp", () => {
        expect(takesPicture(prop, "rectangle")).toBe(true);
        expect(takesPicture({ ...prop, form: "ramp" }, "rectangle")).toBe(true);
        // A form this build doesn't know draws as a block
        expect(takesPicture({ ...prop, form: "arch" }, "rectangle")).toBe(true);
    });
    it("doesn't on stairs, other outlines, models or equipment", () => {
        expect(takesPicture({ ...prop, form: "stairs" }, "rectangle")).toBe(
            false,
        );
        expect(takesPicture(prop, "circle")).toBe(false);
        expect(takesPicture(prop, "polygon")).toBe(false);
        expect(
            takesPicture({ ...prop, model: "pit/marimba-5.0" }, "rectangle"),
        ).toBe(false);
        expect(takesPicture({ ...prop, kind: "equipment" }, "rectangle")).toBe(
            false,
        );
    });
});

describe("the faces a picture is on", () => {
    it("offers the front, both sides or the top of a block", () => {
        expect(pictureFaceChoices(null, 3)).toEqual([
            "front",
            "front,back",
            "top",
        ]);
    });
    it("offers only the top of a flat prop and only the slope of a ramp", () => {
        expect(pictureFaceChoices(null, 0)).toEqual(["top"]);
        expect(pictureFaceChoices("ramp", 0)).toEqual(["top"]);
        expect(pictureFaceChoices("ramp", 1.2)).toEqual(["front"]);
    });
    it("goes where the prop says, or to the first place it can", () => {
        expect(pictureFacesOf(null, null, 3)).toBe("front");
        expect(pictureFacesOf("front,back", null, 3)).toBe("front,back");
        expect(pictureFacesOf("top", null, 3)).toBe("top");
        // A value this build doesn't know, and a choice the prop can't take now
        expect(pictureFacesOf("left,right", null, 3)).toBe("front");
        expect(pictureFacesOf("front", null, 0)).toBe("top");
        expect(pictureFacesOf("top", "ramp", 1.2)).toBe("front");
    });
    it("sizes each face", () => {
        const size = { width: 2.4, depth: 0.3, height: 3 };
        expect(pictureFaceSize("front", null, size)).toEqual({
            across: 2.4,
            up: 3,
        });
        expect(pictureFaceSize("back", null, size)).toEqual({
            across: 2.4,
            up: 3,
        });
        expect(pictureFaceSize("top", null, size)).toEqual({
            across: 2.4,
            up: 0.3,
        });
        // A ramp's front is its slope
        expect(
            pictureFaceSize("front", "ramp", { width: 2, depth: 3, height: 4 }),
        ).toEqual({ across: 2, up: 5 });
    });
});

describe("coverCrop", () => {
    it("shows all of a picture the face's shape", () => {
        expect(coverCrop(2, 2)).toEqual({ u0: 0, v0: 0, u1: 1, v1: 1 });
    });
    it("cuts the top and bottom for a wider face", () => {
        expect(coverCrop(1, 2)).toEqual({ u0: 0, v0: 0.25, u1: 1, v1: 0.75 });
    });
    it("cuts the sides for a taller face", () => {
        expect(coverCrop(2, 1)).toEqual({ u0: 0.25, v0: 0, u1: 0.75, v1: 1 });
    });
    it("shows everything when a size is missing", () => {
        expect(coverCrop(0, 1)).toEqual({ u0: 0, v0: 0, u1: 1, v1: 1 });
        expect(coverCrop(1, Number.NaN)).toEqual({
            u0: 0,
            v0: 0,
            u1: 1,
            v1: 1,
        });
    });
});

describe("a picked image", () => {
    it("keeps its size up to the limit and scales down past it", () => {
        expect(storedPictureSize(800, 600)).toEqual({
            width: 800,
            height: 600,
        });
        expect(storedPictureSize(2048, 100)).toEqual({
            width: 2048,
            height: 100,
        });
        expect(storedPictureSize(4096, 2048)).toEqual({
            width: 2048,
            height: 1024,
        });
        expect(storedPictureSize(10, 10000, 100)).toEqual({
            width: 1,
            height: 100,
        });
    });
    it("tells a PNG from a JPEG from anything else", () => {
        expect(
            pictureTypeOf(
                new Uint8Array([
                    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
                ]),
            ),
        ).toBe("image/png");
        expect(pictureTypeOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(
            "image/jpeg",
        );
        expect(pictureTypeOf(new Uint8Array([0x47, 0x49, 0x46]))).toBeNull();
        expect(pictureTypeOf(new Uint8Array())).toBeNull();
    });
    it("is named after its file", () => {
        expect(pictureNameOfFile("Act 1 panel.jpg")).toBe("Act 1 panel");
        expect(pictureNameOfFile(".png")).toBe("Picture");
    });
});
