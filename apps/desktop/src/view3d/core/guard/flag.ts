/**
 * The flag family: the 6 ft flag's holds, positions and moves, and the swing
 * flags' holds. Swing flags and a pair of swing flags are not a guard
 * family of their own: they keep their one hold whatever the flag does.
 * Frame and landmarks as in `holds.ts`. Pure: no three.js.
 */
import { add, armTo, mul, round3, sub, unit } from "../instruments/arm";
import type { ArmTargets, Hold, HoldState } from "../instruments/holds";
import type { Vec3 } from "../instruments/mesh";
import type { GuardFamily } from "./index";
import type { GuardMove, MoveKey } from "./move";

/**
 * The 6 ft flag presented (Star Line and other guard instruction pages, parade
 * photos, 2026-11-10): the left hand covers the butt at the belly button,
 * the right hand grips the pole 0.6 m up it at about nose height, and the
 * pole leans 25 degrees forward and out to the performer's right, the
 * silk above and ahead of the head.
 */
const FLAG_BUTT: Vec3 = [0.0, 1.05, 0.2];
const FLAG_POLE: Vec3 = unit([-0.25, 0.9, 0.3]);
/** The flag's right-hand grip, up the pole from the butt (guard.ts: the butt is 0.6 below it). */
const FLAG_GRIP: Vec3 = add(FLAG_BUTT, mul(FLAG_POLE, 0.6));
const FLAG_PRESENT: Hold = {
    family: "flag",
    state: "up",
    right: armTo(
        "right",
        sub(FLAG_GRIP, mul(FLAG_POLE, 0.07)),
        FLAG_POLE,
        [-1, -0.3, 0.2],
    ),
    left: armTo(
        "left",
        sub(FLAG_BUTT, mul(FLAG_POLE, 0.05)),
        FLAG_POLE,
        [1, -0.6, 0],
    ),
    instrument: {
        origin: round3(FLAG_GRIP),
        bellAxis: FLAG_POLE,
        capsAxis: [0, 0, 1],
    },
};

/** The flag at the right side, pole vertical, left arm down. */
const FLAG_SIDE = (state: HoldState): Hold => ({
    family: "flag",
    state,
    right: {
        elbow: [-0.306, 1.233, -0.024],
        wrist: [-0.3, 1.0, 0.1],
        fingers: unit([0, 1, 0]),
    },
    left: {
        elbow: [0.231, 1.202, -0.047],
        wrist: [0.25, 0.95, 0.03],
        fingers: unit([0, -1, 0]),
    },
    instrument: {
        origin: [-0.3, 1.0, 0.1],
        bellAxis: [0.0, 1.0, 0.0],
        capsAxis: [0.0, 0.0, 1.0],
    },
});

/** The flag's holds: presented when up, at the right side at carry and trail. */
export const FLAG_HOLDS: Record<HoldState, Hold> = {
    up: FLAG_PRESENT,
    carry: FLAG_SIDE("carry"),
    trail: FLAG_SIDE("trail"),
};

/**
 * Swing flags wait at down 45 (owner, 2026-10-09), ready to start
 * swinging: the arm straight, out and down at 45 degrees from the shoulder
 * and a little forward, the pole running on along the arm from a short tab
 * in the fist. The silk trails back from the pole and a little down, so its
 * fly clears the ground. One swing flag rides the right hand with the left
 * arm relaxed at the side; a pair puts one in each hand, mirrored.
 */
const DOWN45_RIGHT: ArmTargets = {
    elbow: [-0.327, 1.255, 0.036],
    wrist: [-0.5, 1.082, 0.086],
    fingers: unit([-0.69, -0.69, 0.2]),
};
/** The same targets on the other side of the body's center plane. */
const mirrorArm = (a: ArmTargets): ArmTargets => ({
    elbow: [-a.elbow[0], a.elbow[1], a.elbow[2]],
    wrist: [-a.wrist[0], a.wrist[1], a.wrist[2]],
    fingers: [-a.fingers[0], a.fingers[1], a.fingers[2]],
});
const DOWN45_LEFT = mirrorArm(DOWN45_RIGHT);
const SWING_INSTRUMENT: Hold["instrument"] = {
    origin: DOWN45_RIGHT.wrist,
    // the pole along the arm; the silk's face, so its fly (+X) trails back
    bellAxis: unit([-0.69, -0.69, 0.2]),
    capsAxis: [0.719, -0.687, 0.109],
};
const SWING_FLAG = (state: HoldState): Hold => ({
    family: "swingFlag",
    state,
    right: DOWN45_RIGHT,
    left: {
        elbow: [0.231, 1.202, -0.047],
        wrist: [0.25, 0.95, 0.03],
        fingers: unit([0, -1, 0]),
    },
    instrument: SWING_INSTRUMENT,
});
const DOUBLE_SWING_FLAG = (state: HoldState): Hold => ({
    family: "doubleSwingFlag",
    state,
    right: DOWN45_RIGHT,
    left: DOWN45_LEFT,
    instrument: SWING_INSTRUMENT,
});
export const SWING_FLAG_HOLDS: Record<HoldState, Hold> = {
    up: SWING_FLAG("up"),
    carry: SWING_FLAG("carry"),
    trail: SWING_FLAG("trail"),
};
export const DOUBLE_SWING_FLAG_HOLDS: Record<HoldState, Hold> = {
    up: DOUBLE_SWING_FLAG("up"),
    carry: DOUBLE_SWING_FLAG("carry"),
    trail: DOUBLE_SWING_FLAG("trail"),
};

/**
 * Where a hand goes on the 6 ft flag's pole, meters up its +Z from the
 * right hand's grip (`flag6` in guard.ts: the pole runs from -0.6 to 1.23).
 */
const ON = {
    /** The hand cupped over the bottom cap (the cap is at -0.6). */
    bottomCap: -0.575,
    /** Where the right hand holds the pole at right shoulder: the model's origin. */
    grip: 0,
    /** The tape where the silk starts. */
    tab: 0.345,
} as const;
/** The bottom cap itself. */
const BOTTOM_CAP = -0.6;
/** Two hands side by side on the pole are this far apart. */
const HAND_WIDTH = 0.09;

/** The belly button, a fist off the body: where a drop spin's hands work. */
const BELLY: Vec3 = [0, 1.1, 0.2];
/** How far in front of the body the pole turns, clear of the face. */
const SPIN_PLANE = 0.25;

/**
 * The pole in the plane across the body, `turns` counterclockwise from
 * upright as the performer sees it (a quarter: the tip to the performer's
 * left), with the point `on` meters up it at `x` and `height`. The silk
 * lies in the plane, trailing the pole.
 */
function poleAcross(
    turns: number,
    on: number,
    [x, height]: [number, number],
): Hold["instrument"] {
    const a = 2 * Math.PI * turns;
    const toTip = round3([Math.sin(a), Math.cos(a), 0]);
    return {
        origin: round3(sub([x, height, SPIN_PLANE], mul(toTip, on))),
        bellAxis: toTip,
        capsAxis: [0, 0, 1],
    };
}

/** Right shoulder: the pole upright on the center line, the left hand on the bottom cap at the belly button, the right hand up the pole at mouth height. */
const RIGHT_SHOULDER: Omit<MoveKey, "at"> = {
    piece: poleAcross(0, BOTTOM_CAP, [0, BELLY[1]]),
    right: { on: ON.grip },
    left: { on: ON.bottomCap },
};
/** The left hand off the pole, open at the belly button for the pole to come to it. */
const LEFT_WAITS: MoveKey["left"] = {
    wrist: [0.05, 1.1, 0.14],
    fingers: [-0.4, 0.2, 1],
};
/** The right hand off the pole, on its way back up the center line to take it at right shoulder. */
const RIGHT_WAITS: MoveKey["right"] = {
    wrist: [-0.1, 1.4, 0.19],
    fingers: [0.5, 0.5, 1],
};

/**
 * A drop spin's key while one hand turns the pole: at count `at` the pole
 * is an eighth of a turn on for every quarter count, `hand` holds it `on`
 * meters up from the grip, on the center line at `height`, and the other
 * hand waits.
 */
function turnedBy(
    hand: "right" | "left",
    at: number,
    on: number,
    height: number,
): MoveKey {
    const piece = poleAcross(at / 2, on, [0, height]);
    return hand === "right"
        ? { at, piece, right: { on }, left: LEFT_WAITS }
        : { at, piece, right: RIGHT_WAITS, left: { on } };
}

/**
 * The drop spin: half a turn a count in the plane across the body,
 * counterclockwise as the performer sees it, silk-down on the odd counts
 * and back at right shoulder on the even ones. The hands pass the pole at
 * the belly button: the right turns it down while the left lets go, the
 * left takes it next to the right and brings it up. The pole slides
 * through the turning hand, so the tab is at the belly when the silk is
 * down (the tip clear of the ground) and the bottom cap when it is up.
 *
 * A key every quarter count: between keys the pole's origin goes in a
 * straight line, and with keys a quarter turn apart the turning hand
 * would swing a hand's length off the center line.
 */
const DROP_SPIN: GuardMove = {
    id: "flag.dropSpin",
    family: "flag",
    kind: "spin",
    lead: 0,
    loop: 2,
    plane: "toaster",
    keys: [
        { at: 0, ...RIGHT_SHOULDER },
        // the left hand lets go; the right turns the tip over to the performer's left
        turnedBy("right", 0.25, 0.09, 1.54),
        // level, the tip to the performer's left: the right hand is coming down the center line, the pole sliding through it toward the tab
        turnedBy("right", 0.5, 0.17, 1.38),
        // the tip swings down on the performer's left, the tab nearly at the right hand
        turnedBy("right", 0.75, 0.26, 1.22),
        // silk down: the right hand has the tab at the belly button and the left takes the pole next to it, on the bottom cap's side
        {
            at: 1,
            piece: poleAcross(0.5, ON.tab, [0, BELLY[1] - HAND_WIDTH / 2]),
            right: { on: ON.tab },
            left: { on: ON.tab - HAND_WIDTH },
        },
        // the right hand lets go; the left stays at the belly and turns the tip up on the performer's right
        turnedBy("left", 1.25, 0.05, 1.14),
        // level, the tip to the performer's right: the pole is sliding down through the left hand toward its bottom cap
        turnedBy("left", 1.5, -0.16, 1.135),
        // the tip swings up on the performer's right, the bottom cap nearly at the left hand
        turnedBy("left", 1.75, -0.37, 1.13),
        // upright again at right shoulder: the left hand on the bottom cap, the right takes the pole at the grip
        { at: 2, ...RIGHT_SHOULDER },
    ],
};

/** The flag's positions (none yet: box B adds them) and moves. */
export const FLAG: GuardFamily = {
    positions: {},
    moves: { "flag.dropSpin": DROP_SPIN },
};
