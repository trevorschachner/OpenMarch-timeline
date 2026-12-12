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
 * model's origin (`flag6` in guard.ts: the pole runs from the bottom cap at
 * -0.6 to the tip at 1.23).
 */
const ON = {
    /** The tape where the silk starts: the point a drop spin turns about. */
    tab: 0.345,
    /** The right hand in a drop spin, its little finger against the tab on the silk's side. */
    aboveTab: 0.39,
    /** The left hand in a drop spin, next to the right on the bottom cap's side. */
    belowTab: 0.3,
} as const;

/** The belly button, a fist off the body: where a drop spin's hands work. */
const BELLY: Vec3 = [0, 1.1, 0.2];
/** How far in front of the body the pole turns, clear of the face. */
const SPIN_PLANE = 0.25;

/**
 * The pole in the plane across the body, `turns` counterclockwise from
 * upright as the performer sees it (a quarter: the tip to the performer's
 * left), its tab on the center line at the belly button's height. The
 * silk lies in the plane, trailing the pole.
 */
function poleAboutTab(turns: number): Hold["instrument"] {
    const a = 2 * Math.PI * turns;
    const toTip = round3([Math.sin(a), Math.cos(a), 0]);
    return {
        origin: round3(sub([0, BELLY[1], SPIN_PLANE], mul(toTip, ON.tab))),
        bellAxis: toTip,
        capsAxis: [0, 0, 1],
    };
}

const RIGHT_HOLDS: MoveKey["right"] = { on: ON.aboveTab };
const LEFT_HOLDS: MoveKey["left"] = { on: ON.belowTab };
/** A hand off the pole, open just behind it at the belly button for the pole to come round to it. */
const RIGHT_WAITS: MoveKey["right"] = {
    wrist: [-0.06, 1.12, 0.14],
    fingers: [0.4, 0.2, 1],
};
const LEFT_WAITS: MoveKey["left"] = {
    wrist: [0.06, 1.08, 0.14],
    fingers: [-0.4, 0.2, 1],
};

/** A drop spin's key at count `at`: the pole half a turn on for every count, and what each hand does. */
const dropSpinKey = (
    at: number,
    right: MoveKey["right"],
    left: MoveKey["left"],
): MoveKey => ({ at, piece: poleAboutTab(at / 2), right, left });

/**
 * The drop spin: half a turn a count in the plane across the body,
 * counterclockwise as the performer sees it, silk-down on the odd counts
 * and upright on the even ones. The pole turns about its tab, which stays
 * at the belly button: upright the bottom cap is just off the ground,
 * silk-down it is overhead and the tip just off the ground. Both hands
 * work at the tab and pass the pole between them: the right turns it down
 * while the left lets go, the left takes it next to the right as it comes
 * to silk-down and brings it up while the right lets go. Nothing slides
 * through a hand; the hands travel along the pole only in the blend from
 * and to the position underneath.
 *
 * A key every quarter count: between keys the pole's origin goes in a
 * straight line, and with keys a quarter turn apart the tab would dip
 * 0.1 m off the belly button mid-way.
 */
const DROP_SPIN: GuardMove = {
    id: "flag.dropSpin",
    family: "flag",
    kind: "spin",
    lead: 0,
    loop: 2,
    plane: "toaster",
    keys: [
        // upright, both hands at the tab
        dropSpinKey(0, RIGHT_HOLDS, LEFT_HOLDS),
        // the left hand lets go; the right wrist turns the tip over to the performer's left
        dropSpinKey(0.25, RIGHT_HOLDS, LEFT_WAITS),
        // level, the tip to the performer's left
        dropSpinKey(0.5, RIGHT_HOLDS, LEFT_WAITS),
        // the tip swings down on the performer's left, the bottom cap up past the right shoulder; the left hand takes the pole next to the right
        dropSpinKey(0.75, RIGHT_HOLDS, LEFT_HOLDS),
        // silk down, both hands at the tab
        dropSpinKey(1, RIGHT_HOLDS, LEFT_HOLDS),
        // the right hand lets go; the left wrist turns the tip up on the performer's right
        dropSpinKey(1.25, RIGHT_WAITS, LEFT_HOLDS),
        // level, the tip to the performer's right
        dropSpinKey(1.5, RIGHT_WAITS, LEFT_HOLDS),
        // the tip swings up on the performer's right, the bottom cap down past the left hip; the right hand takes the pole back
        dropSpinKey(1.75, RIGHT_HOLDS, LEFT_HOLDS),
        // upright again, both hands at the tab
        dropSpinKey(2, RIGHT_HOLDS, LEFT_HOLDS),
    ],
};

/** The flag's positions (none yet: box B adds them) and moves. */
export const FLAG: GuardFamily = {
    positions: {},
    moves: { "flag.dropSpin": DROP_SPIN },
};
