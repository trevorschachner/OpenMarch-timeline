import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { formGeometry } from "../formGeometry";

/** The solid's triangles as corner triples. */
function triangles(geometry: ReturnType<typeof formGeometry>) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const position = flat.getAttribute("position");
    const out: Vector3[][] = [];
    for (let i = 0; i < position.count; i += 3)
        out.push(
            [0, 1, 2].map((k) =>
                new Vector3().fromBufferAttribute(position, i + k),
            ),
        );
    return out;
}

/** Six times the volume enclosed by outward-wound triangles; negative when wound inward. */
const volume6 = (faces: Vector3[][]) =>
    faces.reduce((sum, [a, b, c]) => sum + a.dot(b.clone().cross(c)), 0);

describe("formGeometry", () => {
    it("fits a ramp to the unit block: base on the ground, centered, 1 tall", () => {
        const geometry = formGeometry("ramp", 1);
        geometry.computeBoundingBox();
        const { min, max } = geometry.boundingBox!;
        expect(min.toArray()).toEqual(
            [-0.5, 0, -0.5].map((v) => expect.closeTo(v, 6)),
        );
        expect(max.toArray()).toEqual(
            [0.5, 1, 0.5].map((v) => expect.closeTo(v, 6)),
        );
    });

    it("puts a ramp's high edge at the back (-Z) and nothing above the ground at the front", () => {
        const corners = triangles(formGeometry("ramp", 1)).flat();
        const top = corners.filter((p) => p.y > 0.999);
        expect(top.length).toBeGreaterThan(0);
        for (const p of top) expect(p.z).toBeCloseTo(-0.5, 6);
        for (const p of corners.filter((c) => c.z > 0.499))
            expect(p.y).toBeCloseTo(0, 6);
    });

    it("is a closed solid facing outward, half the block for a ramp", () => {
        // A wedge is half its box
        expect(volume6(triangles(formGeometry("ramp", 1))) / 6).toBeCloseTo(
            0.5,
            6,
        );
        // Three steps: treads at 1, 2/3 and 1/3 of the height, a third of the depth each
        expect(volume6(triangles(formGeometry("stairs", 3))) / 6).toBeCloseTo(
            (1 + 2 / 3 + 1 / 3) / 3,
            6,
        );
    });

    it("gives stairs a top tread at full height at the back", () => {
        const corners = triangles(formGeometry("stairs", 4)).flat();
        const top = corners.filter((p) => p.y > 0.999);
        expect(Math.min(...top.map((p) => p.z))).toBeCloseTo(-0.5, 6);
        expect(Math.max(...top.map((p) => p.z))).toBeCloseTo(-0.25, 6);
    });
});
