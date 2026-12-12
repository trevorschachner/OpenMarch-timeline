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

    it("is caught level on count 2: right hand under at the neck, left over the muzzle end, wrists below elbows", () => {
        const s = sampleMove(TOSS, ctx(2), 1);
        expect(s.inAir).toBe(false);
        const h = s.hold;
        expect(h.instrument.bellAxis[0]).toBeGreaterThan(0.999); // level, muzzle to the performer's left
        expect(h.instrument.capsAxis[1]).toBeGreaterThan(0.999); // top up
        // each hand's middle is on the rifle: the right at the neck, the left near the muzzle
        const middle = (arm: Hold["right"]) =>
            add(arm.wrist, mul(arm.fingers, 0.075));
        middle(h.right).forEach((v, i) =>
            expect(v).toBeCloseTo(pointOn(h, 0)[i], 6),
        );
        expect(middle(h.left)[0]).toBeGreaterThan(pointOn(h, 0.5)[0]);
        expect(middle(h.left)[0]).toBeLessThan(pointOn(h, 0.61)[0]);
        // under and over: the palms face up and down as nearly as hands
        // whose fingers tilt 31 degrees from level can (0.857)
        expect(h.right.wrist[1]).toBeLessThan(h.instrument.origin[1]);
        expect(palmOf("right", h.right)[1]).toBeGreaterThan(0.85);
        expect(h.left.wrist[1]).toBeGreaterThan(h.instrument.origin[1]);
        expect(palmOf("left", h.left)[1]).toBeLessThan(-0.85);
        expect(h.right.wrist[1]).toBeLessThan(h.right.elbow[1]);
        expect(h.left.wrist[1]).toBeLessThan(h.left.elbow[1]);
    });

    it("looks up 25 degrees while the piece is up, and not before or after", () => {
        expect(at(1.5, 4).head).toEqual({ pitch: 25, roll: 0, yaw: 0 });
        expect(at(0, 4).head).toBeUndefined();
        expect(at(4, 4).head).toBeUndefined();
    });
});
