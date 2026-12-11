/**
 * The flag family: the 6 ft flag's holds and positions, and the swing
 * flags' holds. Swing flags and a pair of swing flags are not a guard
 * family of their own: they keep their one hold whatever the flag does.
 * Frame and landmarks as in `holds.ts`. Pure: no three.js.
 */
import { add, armTo, mul, round3, sub, unit } from "../instruments/arm";
import type { ArmTargets, Hold, HoldState } from "../instruments/holds";
import type { Vec3 } from "../instruments/mesh";
import type { GuardFamily } from "./index";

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

/** The flag's positions and moves: none yet (box B adds them). */
export const FLAG: GuardFamily = { positions: {}, moves: {} };
