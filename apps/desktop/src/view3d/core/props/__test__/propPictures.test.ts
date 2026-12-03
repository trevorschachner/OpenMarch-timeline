import { describe, expect, it } from "vitest";
import {
    PICTURE_QUAD_INDEX,
    pictureQuad,
    writePictureUvs,
} from "../propPictures";

/** The way a quad faces: its first triangle's normal */
function facing(quad: readonly number[]): number[] {
    const [a, b, c] = PICTURE_QUAD_INDEX.slice(0, 3).map((i) =>
        quad.slice(i * 3, i * 3 + 3),
    );
    const u = b.map((v, i) => v - a[i]);
    const v = c.map((w, i) => w - a[i]);
    return [
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0],
    ].map((n) => n + 0);
}

describe("pictureQuad", () => {
    it("lays a block's front toward the audience and its back away", () => {
        expect(facing(pictureQuad("front", null))).toEqual([0, 0, 1]);
        expect(facing(pictureQuad("back", null))).toEqual([0, 0, -1]);
    });
    it("lays the top facing up, the audience's edge at the picture's bottom", () => {
        const top = pictureQuad("top", null);
        expect(facing(top)).toEqual([0, 1, 0]);
        // bottom left, then bottom right: the front edge at full height
        expect(top.slice(0, 6)).toEqual([-0.5, 1, 0.5, 0.5, 1, 0.5]);
    });
    it("lays a ramp's front up its slope, from the ground at the front to the high back edge", () => {
        const slope = pictureQuad("front", "ramp");
        expect(slope).toEqual([
            -0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 1, -0.5, -0.5, 1, -0.5,
        ]);
        const [, up, out] = facing(slope);
        expect(up).toBeGreaterThan(0);
        expect(out).toBeGreaterThan(0);
    });
    it("draws stairs' block faces as a block's", () => {
        expect(pictureQuad("front", "stairs")).toEqual(
            pictureQuad("front", null),
        );
    });
});

describe("writePictureUvs", () => {
    const crop = { u0: 0.25, v0: 0, u1: 0.75, v1: 1 };
    it("maps the crop onto the corners, bottom left first", () => {
        const out = new Float32Array(8);
        writePictureUvs(out, crop, "front");
        expect([...out]).toEqual([0.25, 0, 0.75, 0, 0.75, 1, 0.25, 1]);
        writePictureUvs(out, crop, "top");
        expect([...out]).toEqual([0.25, 0, 0.75, 0, 0.75, 1, 0.25, 1]);
    });
    it("mirrors the back, as a print seen from behind", () => {
        const out = new Float32Array(8);
        writePictureUvs(out, crop, "back");
        expect([...out]).toEqual([0.75, 0, 0.25, 0, 0.25, 1, 0.75, 1]);
    });
});
