// @vitest-environment node
import { describe, expect, it } from "vitest";
import { loopedBy, nearestTo, straightened, type XY } from "../rippleLoop";

const ring = (cx: number, cy: number, rx: number, ry = rx, turn = 1): XY[] =>
    Array.from({ length: 41 }, (_, i) => {
        const a = (i / 40) * turn * 2 * Math.PI;
        return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry };
    });

describe("straightened", () => {
    it("takes the wobble out of a line, and keeps a real turn", () => {
        const wobbly = Array.from({ length: 21 }, (_, i) => ({
            x: i * 10,
            y: i % 2 === 0 ? 3 : -3,
        }));
        expect(straightened(wobbly, 10)).toEqual([wobbly[0], wobbly[20]]);
        const corner = [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 100, y: 100 },
        ];
        expect(straightened(corner, 10)).toEqual(corner);
    });
});

describe("loopedBy", () => {
    const LINE = new Map(
        Array.from({ length: 8 }, (_, i) => [i + 1, { x: i * 40, y: 0 }]),
    );
    it("takes those inside", () => {
        expect(loopedBy(ring(60, 0, 45), LINE)).toEqual([2, 3]);
        expect(loopedBy(ring(60, 0, 45, 45, 0.8), LINE)).toEqual([2, 3]);
        expect(loopedBy(ring(60, 200, 45), LINE)).toEqual([]);
    });
});

describe("nearestTo", () => {
    it("is the nearest within reach", () => {
        const at = new Map([
            [1, { x: 0, y: 0 }],
            [2, { x: 10, y: 0 }],
        ]);
        expect(nearestTo({ x: 7, y: 0 }, at, 8)).toBe(2);
        expect(nearestTo({ x: 30, y: 0 }, at, 8)).toBeNull();
    });
});
