// @vitest-environment node
import { describe, expect, it } from "vitest";
import { add, mul } from "../../instruments/arm";
import type { Hold } from "../../instruments/holds";
import type { Vec3 } from "../../instruments/mesh";
import { airBucket } from "../arc";
import { guardMoveOf, holdOf } from "../index";
import { palmOf } from "../pose";
import { sampleMove, type MoveContext } from "../sample";
import { checkMove } from "./checkMove";

const PORT = holdOf("rifle", "rifle.portArms");
const PRESENT = holdOf("rifle", "rifle.present");
const TOSS = guardMoveOf("builtin:rifle.toss1")!;
const AIR = TOSS.air!;

/** A cue of `length` counts between port arms, at 120 bpm unless told. */
const ctx = (length: number, secondsPerCount = 0.5): MoveContext => ({
    length,
    airSeconds: airBucket((length - 1) * secondsPerCount),
    from: PORT,
    to: PORT,
});
const at = (t: number, length = 2): Hold =>
    sampleMove(TOSS, ctx(length), t).hold;
/** A point `on` meters up the rifle from the wrist of the stock. */
const pointOn = (h: Hold, on: number): Vec3 =>
    add(h.instrument.origin, mul(h.instrument.bellAxis, on));

describe("the rifle single toss", () => {
    it("is one turn in the toaster plane about the bolt, with half a count of prep", () => {
        expect(TOSS).toMatchObject({
            id: "rifle.toss1",
            family: "rifle",
            kind: "toss",
            lead: 0.5,
        });
        expect(Math.abs(AIR.turns)).toBe(1);
        expect(AIR).toMatchObject({
            plane: "toaster",
            catchEarly: 0,
            minLength: 2,
        });
        // the bolt plate runs from 0.045 to 0.205 m up the rifle (guard.ts)
        expect(AIR.balance).toBeGreaterThan(0.045);
        expect(AIR.balance).toBeLessThan(0.205);
    });

    it("passes the move checks from port arms", () =>
        checkMove(TOSS, { from: PORT, to: PORT, lengths: [2, 3, 6] }));

    it("passes the move checks from present", () => {
        checkMove(TOSS, { from: PRESENT, to: PRESENT });
        checkMove(TOSS, { from: PRESENT, to: PORT });
        checkMove(TOSS, { from: PORT, to: PRESENT });
    });

    it("releases at shoulder height and peaks about 1 ft above it at 120 bpm, length 2", () => {
        const release = pointOn(at(0), AIR.balance)[1];
        expect(release).toBeGreaterThan(1.3);
        expect(release).toBeLessThan(1.5);
        let peak = -Infinity;
        for (let t = 0; t <= 1; t += 1 / 240)
            peak = Math.max(peak, pointOn(at(t), AIR.balance)[1]);
        expect(peak - release).toBeGreaterThan(0.28);
        expect(peak - release).toBeLessThan(0.33);
    });

    it("rises through the prep without a dip", () => {
        let last = pointOn(at(-0.5), AIR.balance)[1];
        for (let t = -0.5 + 1 / 60; t <= 0; t += 1 / 60) {
            const y = pointOn(at(t), AIR.balance)[1];
            expect(y).toBeGreaterThanOrEqual(last - 1e-9);
            last = y;
        }
    });

    it("turns the way the push sends it: the butt goes down and the muzzle comes up over the top", () => {
        // the prep: the right hand has pushed the butt below the muzzle by the release
        const release = at(0);
        expect(release.instrument.bellAxis[0]).toBeGreaterThan(0.5); // muzzle still to the performer's left
        expect(pointOn(release, -0.3)[1]).toBeLessThan(
            pointOn(release, 0.61)[1],
        );
        // a quarter of the way through the air the muzzle points up
        const quarter = at(0.25).instrument.bellAxis;
        expect(quarter[1]).toBeGreaterThan(0.8);
        // halfway, to the performer's right
        expect(at(0.5).instrument.bellAxis[0]).toBeLessThan(-0.8);
        // and it stays in the plane across the body
        for (const t of [0, 0.25, 0.5, 0.75, 1])
            expect(at(t).instrument.bellAxis[2]).toBeCloseTo(0, 9);
    });

    it("leaves the hands with the left under a third back from the tip and the right over the butt, and lands with them traded (owner, 2026-12-11)", () => {
        /** How far above the rifle's line a wrist is: along the rifle's top. */
        const above = (h: Hold, arm: Hold["right"]) =>
            arm.wrist.reduce(
                (sum, v, i) =>
                    sum +
                    (v - h.instrument.origin[i]) * h.instrument.capsAxis[i],
                0,
            );
        /** How far up the rifle from the wrist of the stock a hand's middle is. */
        const along = (h: Hold, arm: Hold["right"]) =>
            add(arm.wrist, mul(arm.fingers, 0.075)).reduce(
                (sum, v, i) =>
                    sum +
                    (v - h.instrument.origin[i]) * h.instrument.bellAxis[i],
                0,
            );
        /** The same for the fingertips, a hand's length (0.15 m) from the wrist. */
        const tipsAbove = (h: Hold, arm: Hold["right"]) =>
            above(h, {
                ...arm,
                wrist: add(arm.wrist, mul(arm.fingers, 0.15)),
            });
        const LENGTH = 0.91;
        const [BUTT, TIP] = [-0.3, 0.61];
        const release = at(0);
        // left under, palm up, a third of the rifle back from the tip
        expect(above(release, release.left)).toBeLessThan(-0.02);
        expect(tipsAbove(release, release.left)).toBeLessThan(0);
        expect(palmOf("left", release.left)[1]).toBeGreaterThan(0.9);
        expect(along(release, release.left)).toBeCloseTo(TIP - LENGTH / 3, 2);
        // right on top of the butt, palm down
        expect(above(release, release.right)).toBeGreaterThan(0.02);
        expect(tipsAbove(release, release.right)).toBeGreaterThan(0);
        expect(palmOf("right", release.right)[1]).toBeLessThan(-0.9);
        expect(along(release, release.right)).toBeLessThan(BUTT + 0.08);
        expect(along(release, release.right)).toBeGreaterThan(BUTT);
        const caught = at(1);
        // left on top of the edge of the tip, palm down
        expect(above(caught, caught.left)).toBeGreaterThan(0.02);
        expect(tipsAbove(caught, caught.left)).toBeGreaterThan(0);
        expect(palmOf("left", caught.left)[1]).toBeLessThan(-0.9);
        expect(along(caught, caught.left)).toBeGreaterThan(TIP - 0.08);
        expect(along(caught, caught.left)).toBeLessThan(TIP);
        // right under the curve where the butt meets the middle, palm up
        expect(above(caught, caught.right)).toBeLessThan(-0.02);
        expect(tipsAbove(caught, caught.right)).toBeLessThan(0);
        expect(palmOf("right", caught.right)[1]).toBeGreaterThan(0.9);
        expect(along(caught, caught.right)).toBeCloseTo(0, 3);
    });

    it("is caught level on count 2: right hand under at the neck, left over the muzzle end, wrists below elbows", () => {
        const s = sampleMove(TOSS, ctx(2), 1);
        expect(s.inAir).toBe(false);
        const h = s.hold;
        expect(h.instrument.bellAxis[0]).toBeGreaterThan(0.999); // level, muzzle to the performer's left
        expect(h.instrument.capsAxis[1]).toBeGreaterThan(0.999); // top up
        // each hand's middle is at the rifle: the right at the neck, on
        // the wood's underside just below the rifle's line, the left near
        // the muzzle
        const middle = (arm: Hold["right"]) =>
            add(arm.wrist, mul(arm.fingers, 0.075));
        expect(middle(h.right)[0]).toBeCloseTo(pointOn(h, 0)[0], 6);
        expect(middle(h.right)[2]).toBeCloseTo(pointOn(h, 0)[2], 6);
        expect(pointOn(h, 0)[1] - middle(h.right)[1]).toBeCloseTo(0.04, 6);
        expect(middle(h.left)[0]).toBeGreaterThan(pointOn(h, 0.5)[0]);
        expect(middle(h.left)[0]).toBeLessThan(pointOn(h, 0.61)[0]);
        // under and over
        expect(h.right.wrist[1]).toBeLessThan(h.instrument.origin[1]);
        expect(palmOf("right", h.right)[1]).toBeGreaterThan(0.95);
        expect(h.left.wrist[1]).toBeGreaterThan(h.instrument.origin[1]);
        expect(palmOf("left", h.left)[1]).toBeLessThan(-0.95);
        expect(h.right.wrist[1]).toBeLessThan(h.right.elbow[1]);
        expect(h.left.wrist[1]).toBeLessThan(h.left.elbow[1]);
    });

    it("looks up 25 degrees while the piece is up, and not before or after", () => {
        expect(at(1.5, 4).head).toEqual({ pitch: 25, roll: 0, yaw: 0 });
        expect(at(0, 4).head).toBeUndefined();
        expect(at(4, 4).head).toBeUndefined();
    });
});
