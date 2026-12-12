/**
 * The rifle family: its holds, positions and moves. The rifle's frame
 * (guard.ts): the origin at the wrist of the stock where the right hand
 * holds it, +Z toward the muzzle (0.61 m), the butt 0.3 m behind, +Y the
 * rifle's top. Frame and landmarks as in `holds.ts`. Pure: no three.js.
 */
import { add, armTo, mul, sub, unit } from "../instruments/arm";
import type { Hold, HoldState } from "../instruments/holds";
import type { Vec3 } from "../instruments/mesh";
import type { GuardFamily } from "./index";
import type { GuardMove } from "./move";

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

/**
 * Where a hand goes on the rifle, meters up its +Z from the wrist of the
 * stock (`RIFLE_STATIONS` and the bolt plate in guard.ts).
 */
const ON = {
    /** Over the edge of the butt (the butt plate is at -0.3). */
    butt: -0.26,
    /** The wrist of the stock, where the right hand carries it. */
    neck: 0,
    /** The middle of the bolt plate (0.045 to 0.205): the balance point, which a toss turns about. */
    bolt: 0.125,
    /** A third of the rifle's length (0.91 m) back from the muzzle: where the left hand lifts a toss. */
    thirdFromTip: 0.307,
    /** Over the edge of the tip (the muzzle is at 0.61). */
    muzzle: 0.56,
} as const;

const PALM_UP: Vec3 = [0, 1, 0];
const PALM_DOWN: Vec3 = [0, -1, 0];
/**
 * A hand under the rifle, cradling it: the whole hand below the rifle's
 * line, the fingers reaching forward under it and a little up.
 */
const FINGERS_UNDER: Vec3 = [0, 0.2, 1];
/** A hand on top of the rifle: the whole hand above its line, the fingers forward over it and a little down. */
const FINGERS_OVER: Vec3 = [0, -0.2, 1];
/** A hand open under where the rifle will land, waiting: the palm tipped up toward it. */
const FINGERS_READY: Vec3 = [0, 0.6, 1];
/**
 * How far off the rifle's line a hand's middle is when it lies on the
 * wood, meters: the wood's edge there (`RIFLE_STATIONS`) and half a
 * hand's thickness. The line runs along the top of the butt and through
 * the middle of the fore-end.
 */
const LIFT = {
    overButt: 0.035,
    underNeck: -0.04,
    underForeEnd: -0.034,
    overTip: 0.026,
} as const;
/** The elbows out to the sides at shoulder height, so the wrists hang below them. */
const ELBOW_OUT_RIGHT: Vec3 = [-1, 0.15, 0];
const ELBOW_OUT_LEFT: Vec3 = [1, 0.15, 0];

/** How far in front of the body a toss turns, clear of the face. */
const TOSS_PLANE = 0.3;
/** Shoulder height: where the bolt is when a single leaves the hands. */
const SHOULDER_HEIGHT = 1.4;

/**
 * The rifle in the plane across the body, muzzle to the performer's left:
 * its bolt at `height` on the center line, the muzzle raised `tiltDeg`
 * above level (the butt as far below).
 */
function rifleAcross(height: number, tiltDeg: number): Hold["instrument"] {
    const a = (tiltDeg * Math.PI) / 180;
    const toMuzzle: Vec3 = [Math.cos(a), Math.sin(a), 0];
    return {
        origin: sub([0, height, TOSS_PLANE], mul(toMuzzle, ON.bolt)),
        bellAxis: toMuzzle,
        capsAxis: [-Math.sin(a), Math.cos(a), 0],
    };
}

/**
 * A toss's grips (owner, 2026-12-11, docs/3d/technique.md): it leaves the
 * hands with the left under the rifle a third of its length back from the
 * tip and the right on top of the butt, and lands with the left on top of
 * the edge of the tip and the right under the curve where the butt meets
 * the middle (the neck). The hands have traded over and under.
 */
/** The grips a toss leaves: the left under, palm up; the right over the butt, palm down. */
const LEFT_FLAT = {
    right: {
        on: ON.butt,
        lift: LIFT.overButt,
        fingers: FINGERS_OVER,
        palm: PALM_DOWN,
    },
    left: {
        on: ON.thirdFromTip,
        lift: LIFT.underForeEnd,
        fingers: FINGERS_UNDER,
        palm: PALM_UP,
    },
} as const;
/** The grips a toss lands in: the right under at the neck, palm up; the left over the tip, palm down; wrists below elbows. */
const RIGHT_FLAT = {
    right: {
        on: ON.neck,
        lift: LIFT.underNeck,
        fingers: FINGERS_UNDER,
        palm: PALM_UP,
        out: ELBOW_OUT_RIGHT,
    },
    left: {
        on: ON.muzzle,
        lift: LIFT.overTip,
        fingers: FINGERS_OVER,
        palm: PALM_DOWN,
        out: ELBOW_OUT_LEFT,
    },
} as const;

/**
 * The single: one turn in the plane across the body, left flat to right
 * flat. The push is on the "and" before the release: the right hand
 * presses the butt down while the left lifts under the bolt, so the butt
 * drops, the muzzle comes up on the performer's left and goes over the
 * top. Seen by the performer that is clockwise, so `turns` is -1. No dip:
 * the rifle only rises through the prep.
 *
 * A first take: the direction follows the right hand pushing the butt down
 * from port arms (muzzle to the performer's left). The owner has not yet
 * checked it against video.
 */
const SINGLE: GuardMove = {
    id: "rifle.toss1",
    family: "rifle",
    kind: "toss",
    lead: 0.5,
    keys: [
        // the hands have taken left flat's grips and the push starts, the rifle already rising
        { at: -0.25, piece: rifleAcross(1.2, 8), ...LEFT_FLAT },
        // the release: the left hand opens under the bolt at shoulder height, the butt already on its way down
        { at: 0, piece: rifleAcross(SHOULDER_HEIGHT, 30), ...LEFT_FLAT },
    ],
    air: {
        turns: -1,
        plane: "toaster",
        balance: ON.bolt,
        catchEarly: 0,
        minLength: 2,
        // caught level in right flat, a little under the release, and ridden down into the next position
        catch: { at: 0, piece: rifleAcross(1.36, 0), ...RIGHT_FLAT },
        // the hands wait under where it will land, the eyes on the rifle
        ready: {
            right: {
                wrist: [-0.15, 1.27, 0.24],
                fingers: FINGERS_READY,
                out: ELBOW_OUT_RIGHT,
            },
            left: {
                wrist: [0.32, 1.3, 0.24],
                fingers: FINGERS_READY,
                out: ELBOW_OUT_LEFT,
            },
            head: { pitch: 25, roll: 0 },
        },
    },
};

export const RIFLE: GuardFamily = {
    positions: {
        "rifle.portArms": PORT_ARMS,
        "rifle.present": RIFLE_PRESENT,
    },
    moves: { "rifle.toss1": SINGLE },
    defaultPosition: "rifle.portArms",
};
