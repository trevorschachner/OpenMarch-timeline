// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    isLoop,
    loopedBy,
    nearestTo,
    straightened,
    type XY,
} from "../rippleLoop";

const WOBBLE = 10;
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

describe("isLoop", () => {
    it("is one that comes round, closed or nearly", () => {
        expect(isLoop(ring(0, 0, 100), WOBBLE)).toBe(true);
        expect(isLoop(ring(0, 0, 100, 100, 0.75), WOBBLE)).toBe(true);
        // Long and thin, round a rank
        expect(isLoop(ring(0, 0, 400, 25), WOBBLE)).toBe(true);
    });

    it("isn't a box drawn straight, on a bow, or round one corner of it", () => {
        const across = { x: 200, y: 120 };
        expect(isLoop([{ x: 0, y: 0 }, across], WOBBLE)).toBe(false);
        expect(isLoop([{ x: 0, y: 0 }, { x: 200, y: 0 }, across], WOBBLE)).toBe(
            false,
        );
        expect(isLoop(ring(0, 0, 100, 100, 0.4), WOBBLE)).toBe(false);
    });

    it("isn't a box drawn too far and back a little", () => {
        const out = Array.from({ length: 30 }, (_, i) => ({
            x: i * 10,
            y: i * 6,
        }));
        const back = out
            .slice(16, 29)
            .reverse()
            .map(({ x, y }) => ({ x: x + 3, y }));
        expect(isLoop([...out, ...back], WOBBLE)).toBe(false);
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
