// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Vec3 } from "../../instruments/mesh";
import { holdOf } from "../index";
import type { GuardMove } from "../move";
import { checkMove } from "./checkMove";
import { SPIN, TOSS, tossWith } from "./fixtures";

const PORT = holdOf("rifle", "rifle.portArms");
const PRESENT = holdOf("rifle", "rifle.present");
const rifle = { from: PORT, to: PORT };

const level = (origin: Vec3) => ({ ...TOSS.keys[1].piece, origin });
/** The fixture toss released and caught at `release` and `caught`. */
const tossAt = (release: Vec3, caught: Vec3): GuardMove => ({
    ...TOSS,
    keys: [{ ...TOSS.keys[1], piece: level(release) }],
    air: {
        ...TOSS.air!,
        catch: { ...TOSS.air!.catch, piece: level(caught) },
    },
});

describe("checkMove", () => {
    it("passes a sound toss between any two positions", () => {
        checkMove(TOSS, rifle);
        checkMove(TOSS, { from: PRESENT, to: PORT });
        checkMove(TOSS, { from: PORT, to: PRESENT });
        checkMove(tossWith({ catchEarly: 0.5, turns: 2 }), rifle);
    });

    it("passes a sound spin", () => {
        checkMove(SPIN, rifle);
        checkMove(SPIN, { from: PRESENT, to: PORT });
    });

    it("says which move, length, tempo and count failed", () => {
        const high = tossAt([-0.18, 2.2, 0.3], [-0.18, 1.2, 0.3]);
        expect(() => checkMove(high, rifle)).toThrow(
            /^test\.toss L=2 0\.25s\/count t=-?\d+\.\d{3}: the right wrist is .* out of reach/,
        );
    });

    it("runs only the lengths it is given", () => {
        expect(() => checkMove(TOSS, { ...rifle, lengths: [] })).not.toThrow();
        const high = tossAt([-0.18, 2.2, 0.3], [-0.18, 1.2, 0.3]);
        expect(() => checkMove(high, { ...rifle, lengths: [4] })).toThrow(
            /^test\.toss L=4 /,
        );
    });

    it("fails a toss whose balance point goes through the head", () => {
        const close = tossAt([-0.18, 1.45, 0.12], [-0.18, 1.4, 0.12]);
        expect(() => checkMove(close, rifle)).toThrow(/inside the head/);
    });

    it("fails a spin inside the torso", () => {
        const inside: GuardMove = {
            ...SPIN,
            keys: SPIN.keys.map((k) => ({
                ...k,
                piece: { ...k.piece, origin: [0, 1.2, 0.05] as Vec3 },
            })),
        };
        expect(() => checkMove(inside, rifle)).toThrow(/inside the torso/);
    });

    it("fails a move that lets go of the piece outside the air", () => {
        const free = {
            wrist: [0.2, 1.0, 0.1] as Vec3,
            fingers: [0, -1, 0] as Vec3,
        };
        const dropped = tossWith({
            catch: { ...TOSS.air!.catch, right: free, left: free },
        });
        expect(() => checkMove(dropped, rifle)).toThrow(
            /^test\.toss: the catch has no hand on the piece/,
        );
    });

    it("fails a hand in line with the piece but a meter past its tip", () => {
        // the rifle is off to the performer's right; the hands hold thin air on its line
        const beyond = { right: { on: 1.3 }, left: { on: 1.66 } };
        const far: GuardMove = {
            ...TOSS,
            keys: [
                {
                    ...TOSS.keys[1],
                    ...beyond,
                    piece: level([-1.48, 1.3, 0.3]),
                },
            ],
            air: {
                ...TOSS.air!,
                catch: {
                    ...TOSS.air!.catch,
                    ...beyond,
                    piece: level([-1.48, 1.2, 0.3]),
                },
            },
        };
        expect(() => checkMove(far, rifle)).toThrow(
            /the (right|left) hand is on the piece by the sample, but its wrist is \d\.\d{3} m from it/,
        );
    });

    it("fails a hand said to be on the piece that is past its end, though the other hand holds it", () => {
        // the right hand is on the fore-end; the left is on the rifle's line 0.4 m past the muzzle
        const hands = { right: { on: 0.3 }, left: { on: 1.0 } };
        const half: GuardMove = {
            ...TOSS,
            keys: [
                {
                    ...TOSS.keys[1],
                    ...hands,
                    piece: level([-0.5, 1.3, 0.3]),
                },
            ],
            air: {
                ...TOSS.air!,
                catch: {
                    ...TOSS.air!.catch,
                    ...hands,
                    piece: level([-0.5, 1.2, 0.3]),
                },
            },
        };
        expect(() => checkMove(half, rifle)).toThrow(
            /the left hand is on the piece by the sample, but its wrist is \d\.\d{3} m from it/,
        );
    });

    it("fails a toss whose first key is at the start of its lead, where the position before would hide it", () => {
        const masked = {
            ...TOSS,
            keys: [{ ...TOSS.keys[0], at: -TOSS.lead }, TOSS.keys[1]],
        };
        expect(() => checkMove(masked, rifle)).toThrow(
            /^test\.toss: the first key must come after the lead starts/,
        );
        const early = {
            ...TOSS,
            keys: [{ ...TOSS.keys[0], at: -1 }, TOSS.keys[1]],
        };
        expect(() => checkMove(early, rifle)).toThrow(
            /^test\.toss: the first key must come after the lead starts/,
        );
    });

    it("fails a spin with a lead, which the player would ignore", () => {
        expect(() => checkMove({ ...SPIN, lead: 0.5 }, rifle)).toThrow(
            /^test\.spin: a spin has no prep: its lead must be 0/,
        );
    });

    it("fails keys half a turn apart, which could turn either way", () => {
        const coarse = {
            ...SPIN,
            keys: [SPIN.keys[0], SPIN.keys[2], SPIN.keys[4]],
        };
        expect(() => checkMove(coarse, rifle)).toThrow(
            /^test\.spin: keys 0 and 1 are half a turn apart/,
        );
    });

    it("fails a spin whose loop does not close", () => {
        const open = { ...SPIN, keys: SPIN.keys.slice(0, 4), loop: 1.5 };
        expect(() => checkMove(open, rifle)).toThrow(
            /^test\.spin: the loop's last key is not its first/,
        );
    });

    it("fails a toss that turns the wrong number of times", () => {
        // the catch is half a turn from the release: the piece lands the wrong way up
        const flipped = tossWith({
            catch: {
                ...TOSS.air!.catch,
                piece: { ...TOSS.air!.catch.piece, bellAxis: [-1, 0, 0] },
            },
        });
        expect(() => checkMove(flipped, rifle)).toThrow(
            /^test\.toss: the catch is .* from the release/,
        );
    });

    it("fails a toss with no time in the air", () => {
        expect(() => checkMove(tossWith({ minLength: 1 }), rifle)).toThrow(
            /^test\.toss: no time in the air at its minimum length/,
        );
    });
});
