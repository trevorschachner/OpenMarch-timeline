// @vitest-environment node
import { describe, expect, it } from "vitest";
import { clampToBox, frustumOnGround, horizontalFov } from "../frustum";

describe("horizontalFov", () => {
    it("is wider than the vertical one on a wide picture", () => {
        expect(horizontalFov(90, 1)).toBeCloseTo(Math.PI / 2);
        expect(horizontalFov(40, 16 / 9)).toBeGreaterThan((40 * Math.PI) / 180);
    });
});

describe("frustumOnGround", () => {
    it("draws a press box camera as a wedge opening onto the field", () => {
        // 45 m in front of the front sideline, looking at the middle of the field
        const frustum = frustumOnGround(
            { position: [0, 28, 45], target: [0, 0, -25], fovDeg: 40 },
            1,
        );
        expect(frustum.kind).toBe("wedge");
        if (frustum.kind !== "wedge") return;
        expect(frustum.eye).toEqual({ x: 0, z: 45 });
        // Symmetric about the line of sight, and ending where the camera looks: it marks the
        // view without covering the field behind the subject
        expect(frustum.left.x).toBeCloseTo(-frustum.right.x);
        expect(frustum.left.z).toBeCloseTo(frustum.right.z);
        expect(frustum.left.z).toBeCloseTo(-25);
        // The opening is the field of view: 20° either side of straight ahead
        const angle = Math.atan2(
            Math.abs(frustum.left.x),
            Math.abs(frustum.left.z - 45),
        );
        expect(angle).toBeCloseTo((20 * Math.PI) / 180);
    });

    it("points the wedge where the camera looks", () => {
        // An end zone camera on side 1 looking toward side 2
        const frustum = frustumOnGround({
            position: [-70, 14, -25],
            target: [0, 0, -25],
            fovDeg: 30,
        });
        if (frustum.kind !== "wedge") throw new Error("not a wedge");
        expect(frustum.left.x).toBeCloseTo(0);
        expect(frustum.right.x).toBeCloseTo(0);
        expect(frustum.left.z).not.toBeCloseTo(frustum.right.z);
        expect((frustum.left.z + frustum.right.z) / 2).toBeCloseTo(-25);
    });

    it("draws a camera straight overhead as the rectangle it sees", () => {
        const frustum = frustumOnGround(
            { position: [10, 70, -24.5], target: [10, 0, -25], fovDeg: 40 },
            2,
        );
        expect(frustum.kind).toBe("overhead");
        if (frustum.kind !== "overhead") return;
        const halfDepth = 70 * Math.tan((20 * Math.PI) / 180);
        expect(frustum.corners[0]).toEqual({
            x: 10 - halfDepth * 2,
            z: -25 - halfDepth,
        });
        expect(frustum.corners[2]).toEqual({
            x: 10 + halfDepth * 2,
            z: -25 + halfDepth,
        });
    });

    it("never gives a number that isn't one", () => {
        const frustum = frustumOnGround({
            position: [0, 0.5, 0],
            target: [0, 0.5, 0],
            fovDeg: 40,
        });
        expect(frustum.kind).toBe("overhead");
        const points =
            frustum.kind === "overhead" ? frustum.corners : [frustum.left];
        for (const point of points) {
            expect(Number.isFinite(point.x)).toBe(true);
            expect(Number.isFinite(point.z)).toBe(true);
        }
    });
});

describe("clampToBox", () => {
    const box = { width: 800, height: 600 };

    it("leaves a point inside the box alone", () => {
        expect(clampToBox({ x: 100, y: 200 }, box, 16)).toEqual({
            x: 100,
            y: 200,
            moved: false,
        });
    });

    it("brings a point outside to the edge, inside the margin", () => {
        expect(clampToBox({ x: 400, y: 900 }, box, 16)).toEqual({
            x: 400,
            y: 584,
            moved: true,
        });
        expect(clampToBox({ x: -50, y: -50 }, box, 16)).toEqual({
            x: 16,
            y: 16,
            moved: true,
        });
    });
});
