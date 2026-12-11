/**
 * The rifle family: its holds and positions. The rifle's frame (guard.ts):
 * the origin at the wrist of the stock where the right hand holds it, +Z
 * toward the muzzle (0.61 m), the butt 0.3 m behind, +Y the rifle's top.
 * Frame and landmarks as in `holds.ts`. Pure: no three.js.
 */
import { add, armTo, mul, sub, unit } from "../instruments/arm";
import type { Hold, HoldState } from "../instruments/holds";
import type { Vec3 } from "../instruments/mesh";
import type { GuardFamily } from "./index";

/**
 * The rifle carried level (owner, 2026-10-09): across the front of the
 * body at the waist, top up, the butt out past the right hip and the
 * muzzle to the performer's left. The right hand holds the wrist of the
 * stock, the left the fore-end. Port arms, and every state's hold until a
 * Position cue says otherwise.
 */
const RIFLE_LEVEL = (state: HoldState): Hold => ({
    family: "rifle",
    state,
    right: {
        elbow: [-0.276, 1.217, 0.033],
        wrist: [-0.15, 1.08, 0.22],
        fingers: unit([0.5, 0, 0.85]),
    },
    left: {
        elbow: [0.301, 1.23, 0.022],
        wrist: [0.21, 1.08, 0.22],
        fingers: unit([-0.5, 0, 0.85]),
    },
    instrument: {
        origin: [-0.15, 1.08, 0.22],
        bellAxis: [1.0, 0.0, 0.0],
        capsAxis: [0.0, 1.0, 0.0],
    },
});

/**
 * Present, a first take: the rifle vertical on the body's center line,
 * muzzle up, its top toward the performer and the sling out front. The
 * right hand holds the wrist of the stock near the belly button, the left
 * the fore-end at chest height, the rifle a hand's width in front of the
 * chest. Each hand wraps the rifle from its own side, the fingers across
 * the front.
 */
const PRESENT_GRIP: Vec3 = [0, 1.06, 0.25];
const PRESENT_UP: Vec3 = [0, 1, 0];
/** How far up the rifle the left hand holds the fore-end. */
const PRESENT_FORE_END = 0.28;
/** From the wrist to where the hand closes on the rifle. */
const PRESENT_PALM = 0.07;
const PRESENT_RIGHT_FINGERS: Vec3 = unit([0.7, 0, 0.7]);
const PRESENT_LEFT_FINGERS: Vec3 = unit([-0.7, 0, 0.7]);
const RIFLE_PRESENT: Hold = {
    family: "rifle",
    state: "rifle.present",
    right: armTo(
        "right",
        sub(PRESENT_GRIP, mul(PRESENT_RIGHT_FINGERS, PRESENT_PALM)),
        PRESENT_RIGHT_FINGERS,
        [-1, -0.4, 0.2],
    ),
    left: armTo(
        "left",
        sub(
            add(PRESENT_GRIP, mul(PRESENT_UP, PRESENT_FORE_END)),
            mul(PRESENT_LEFT_FINGERS, PRESENT_PALM),
        ),
        PRESENT_LEFT_FINGERS,
        [1, -0.3, 0],
    ),
    instrument: {
        origin: PRESENT_GRIP,
        bellAxis: PRESENT_UP,
        capsAxis: [0, 0, -1],
    },
};

/** Port arms is the rifle's `up`, so it keeps that state. */
const PORT_ARMS = RIFLE_LEVEL("up");

export const RIFLE_HOLDS: Record<HoldState, Hold> = {
    up: PORT_ARMS,
    carry: RIFLE_LEVEL("carry"),
    trail: RIFLE_LEVEL("trail"),
};

export const RIFLE: GuardFamily = {
    positions: {
        "rifle.portArms": PORT_ARMS,
        "rifle.present": RIFLE_PRESENT,
    },
    moves: {},
    defaultPosition: "rifle.portArms",
};
