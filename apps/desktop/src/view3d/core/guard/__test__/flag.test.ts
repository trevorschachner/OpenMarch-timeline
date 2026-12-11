// @vitest-environment node
import { describe, expect, it } from "vitest";
import { add, dot, mul, sub } from "../../instruments/arm";
import type { Hold } from "../../instruments/holds";
import type { Vec3 } from "../../instruments/mesh";
import { guardMoveOf, holdOf } from "../index";
import { sampleMove, type MoveContext } from "../sample";
import { checkMove } from "./checkMove";

const UP = holdOf("flag", "up");
const SPIN = guardMoveOf("builtin:flag.dropSpin")!;
const BELLY: Vec3 = [0, 1.1, 0.2];
/** Along the pole from the right hand's grip (guard.ts): the bottom cap and the tip. */
const BOTTOM_CAP = -0.6;
const TIP = 1.23;

const ctx = (length: number): MoveContext => ({
    length,
    airSeconds: 0.25,
    from: UP,
    to: UP,
});
const sample = (t: number, length = 4) => sampleMove(SPIN, ctx(length), t);
const at = (t: number, length = 4): Hold => sample(t, length).hold;
const pole = (t: number, length = 4): Vec3 => at(t, length).instrument.bellAxis;
const dist = (a: Vec3, b: Vec3) => Math.hypot(...sub(a, b));
/** How far a wrist is from the pole, end to end. */
function offPole(h: Hold, wrist: Vec3): number {
    const d = sub(wrist, h.instrument.origin);
    const z = h.instrument.bellAxis;
    const along = dot(d, z);
    const past = Math.max(BOTTOM_CAP - along, 0, along - TIP);
    return Math.hypot(...sub(d, mul(z, along)), past);
}

describe("the flag drop spin", () => {
    it("is a two-count loop in the toaster plane with no prep", () => {
        expect(SPIN).toMatchObject({
            id: "flag.dropSpin",
            family: "flag",
            kind: "spin",
            lead: 0,
            loop: 2,
        });
        expect(SPIN.plane ?? "toaster").toBe("toaster");
    });

    it("passes the move checks from the flag's up hold", () =>
        checkMove(SPIN, { from: UP, to: UP, lengths: [1, 2, 3, 4, 6] }));

    it("is silk-down on count 1 and upright on count 2", () => {
        expect(pole(1)[1]).toBeLessThan(-0.95);
        expect(pole(2)[1]).toBeGreaterThan(0.95);
        expect(pole(3)[1]).toBeLessThan(-0.95);
    });

    it("turns half a turn a count, counterclockwise as the performer sees it: the tip goes to the performer's left first", () => {
        expect(pole(0.5)[0]).toBeGreaterThan(0.95); // +X is the performer's left
        expect(pole(1.5)[0]).toBeLessThan(-0.95);
        for (const t of [0.4, 1, 1.7, 2.5, 3.2]) {
            expect(sample(t).turnRate).toBeCloseTo(0.5, 6);
            expect(pole(t)[2]).toBeCloseTo(0, 9); // in the plane across the body
        }
    });

    it("spins two counts of a length-3 cue and stands on the third", () => {
        expect(pole(1, 3)[1]).toBeLessThan(-0.95);
        expect(pole(2, 3)[1]).toBeGreaterThan(0.95);
        const standing = at(2, 3);
        for (const t of [2.25, 2.5, 2.75]) {
            expect(sample(t, 3).turnRate).toBe(0);
            expect(at(t, 3).instrument).toEqual(standing.instrument);
        }
        expect(at(3, 3)).toEqual(UP);
    });

    it("stands at right shoulder on the even counts: pole on the center line, left hand on the bottom cap at the belly button, right hand above it", () => {
        const h = at(2);
        expect(h.instrument.origin[0]).toBeCloseTo(0, 6);
        const cap = add(h.instrument.origin, mul(pole(2), BOTTOM_CAP));
        expect(dist(cap, BELLY)).toBeLessThan(0.06);
        expect(dist(h.left.wrist, cap)).toBeLessThan(0.12);
        expect(h.right.wrist[1]).toBeGreaterThan(1.5);
        expect(offPole(h, h.right.wrist)).toBeLessThan(0.08);
    });

    it("keeps the hands near the belly button: the left all the way round, both on the odd counts", () => {
        for (let t = 0.25; t <= 3.75; t += 1 / 60)
            expect(dist(at(t).left.wrist, BELLY)).toBeLessThan(0.15);
        for (const t of [1, 3]) {
            expect(dist(at(t).right.wrist, BELLY)).toBeLessThan(0.15);
            expect(dist(at(t).left.wrist, at(t).right.wrist)).toBeLessThan(
                0.15,
            );
        }
    });

    it("passes the pole from hand to hand: the right turns it down, the left brings it up", () => {
        // on the way down the left hand has let go
        const down = at(0.5);
        expect(offPole(down, down.right.wrist)).toBeLessThan(0.08);
        expect(offPole(down, down.left.wrist)).toBeGreaterThan(0.1);
        // silk-down, both hands hold it
        const low = at(1);
        expect(offPole(low, low.right.wrist)).toBeLessThan(0.08);
        expect(offPole(low, low.left.wrist)).toBeLessThan(0.08);
        // on the way up the right hand has let go
        const up = at(1.5);
        expect(offPole(up, up.left.wrist)).toBeLessThan(0.08);
        expect(offPole(up, up.right.wrist)).toBeGreaterThan(0.1);
    });

    it("keeps the tip and the bottom cap off the ground", () => {
        for (let t = 0; t <= 4; t += 1 / 60) {
            const { origin, bellAxis } = at(t).instrument;
            expect(origin[1] + bellAxis[1] * TIP).toBeGreaterThan(0.1);
            expect(origin[1] + bellAxis[1] * BOTTOM_CAP).toBeGreaterThan(0.1);
        }
    });
});
