/**
 * The move player: a move, a cue length and a point in counts to a `Hold`
 * (both arms' targets and the piece's frame). A bake row is this sampled
 * once per frame; the renderer puts the piece at `hold.instrument` wherever
 * the hands are, so one sample drives the arms and the piece, in the hand
 * or in the air. Pure: no three.js.
 */
import { FOREARM, UPPER_ARM, mul, sub, unit } from "../instruments/arm";
import type { Hold } from "../instruments/holds";
import type { Vec3 } from "../instruments/mesh";
import { arcPoint, riseFor } from "./arc";
import {
    axisAngle,
    conj,
    compose,
    rotate,
    slerp,
    twist,
    type Frame,
    type Quat,
} from "./frame";
import type { GuardMove, Plane } from "./move";
import {
    READY_ARMS,
    balancePoint,
    changePose,
    holdOfPose,
    mixHead,
    mixReach,
    poseOfHold,
    poseOfKey,
    reachOfHand,
    reachLength,
    trackPose,
    type Pose,
    type Side,
} from "./pose";

export interface MoveContext {
    /** The cue's length in counts. */
    length: number;
    /** Seconds the piece is in the air, already bucketed (`airBucket`); ignored for a spin. */
    airSeconds: number;
    /** The position underneath, before. */
    from: Hold;
    /** The position underneath, after. */
    to: Hold;
}
export interface MoveSample {
    /** Arms, piece frame, head. Its state is the `to` position's. */
    hold: Hold;
    inAir: boolean;
    /**
     * Whether each hand is holding the piece at this instant. False in the
     * air, for a free hand at a key or on its way to or from one, and for
     * a hand that has let go in a spin's blend.
     */
    on: { right: boolean; left: boolean };
    /** Turns per count in the plane at this instant, signed as a toss's `turns`. */
    turnRate: number;
    plane: Plane;
}

/**
 * Each plane's axis in body space: a positive turn is a right-handed turn
 * about it. The toaster's axis points back at the performer, so a positive
 * turn is counterclockwise as the performer sees it: a tip on the
 * performer's left goes down first. The parallel and 45 axes point up, so
 * a positive turn is counterclockwise seen from above: a tip that points
 * forward goes to the performer's left first.
 */
export const PLANE_AXIS: Record<Plane, Vec3> = {
    toaster: [0, 0, -1],
    parallel: [0, 1, 0],
    "45": unit([0, 1, 1]),
};
/** `turns` in `plane` as a rotation. */
const turned = (plane: Plane, turns: number): Quat =>
    axisAngle(PLANE_AXIS[plane], 2 * Math.PI * turns);
/** The turns rotation `q` makes in `plane`, signed as a toss's `turns`, from -0.5 to 0.5. */
export const turnsIn = (plane: Plane, q: Quat): number =>
    twist(q, PLANE_AXIS[plane]) / (2 * Math.PI);

const smooth = (u: number) => {
    const c = Math.min(1, Math.max(0, u));
    return c * c * (3 - 2 * c);
};
/** The length a cue of `length` counts plays at: a toss is never shorter than its minimum. */
export const playedLength = (move: GuardMove, length: number) =>
    Math.max(length, move.air?.minLength ?? 0);

/** Counts of row before the first click, and the row's whole length (lead + length + 1 settle count). */
export function moveSpan(
    move: GuardMove,
    length: number,
): { lead: number; total: number } {
    return {
        lead: move.lead,
        total: move.lead + playedLength(move, length) + 1,
    };
}

/** Counts from the release to the catch of a toss played at `length`; zero when it has no air. */
export function airCounts(move: GuardMove, length: number): number {
    if (!move.air) return 0;
    return Math.max(0, playedLength(move, length) - 1 - move.air.catchEarly);
}

/**
 * A change between two positions of one family at `u` (0 to 1): the
 * piece's frame eased, both hands kept on their grip points.
 */
export function sampleChange(from: Hold, to: Hold, u: number): Hold {
    if (u <= 0) return from;
    if (u >= 1) return to;
    return holdOfPose(
        changePose(poseOfHold(from), poseOfHold(to), smooth(u)),
        to,
    );
}

type Air = NonNullable<GuardMove["air"]>;

/** The piece `u` of the way through the air: its balance point on the arc, turning about it. */
function airFrame(
    air: Air,
    release: Frame,
    caught: Frame,
    rise: number,
    u: number,
): Frame {
    // whole turns, so the piece lands as the catch has it
    const q = compose(
        turned(air.plane, air.turns * u),
        slerp(release.q, caught.q, u),
    );
    const balance = arcPoint(
        balancePoint(release, air.balance),
        balancePoint(caught, air.balance),
        rise,
        u,
    );
    return { q, o: sub(balance, mul(rotate(q, [0, 0, 1]), air.balance)) };
}

/**
 * Counts an arm takes to leave the release for where it waits, and to come
 * from there to the catch: a quarter count, and never more than a quarter
 * of the air time, so the arms wait through the middle half of it and are
 * on the catch grips as the piece lands.
 */
const HAND_COUNTS = 0.25;

/** The toss in the air at count `t` of `counts`: the arms leave the release, wait (`READY_ARMS`, or the move's own) and reach for the catch. */
function airPose(
    move: GuardMove,
    air: Air,
    ctx: MoveContext,
    t: number,
    counts: number,
): Pose {
    const release = poseOfKey(move.keys[move.keys.length - 1]);
    const caught = poseOfKey(air.catch);
    const frame = airFrame(
        air,
        release.frame,
        caught.frame,
        riseFor(ctx.airSeconds),
        t / counts,
    );
    const reach = Math.min(HAND_COUNTS, counts / 4);
    const ready = air.ready ?? {};
    const leave = smooth(t / reach);
    const arrive = smooth((t - (counts - reach)) / reach);
    const hand = (side: Side) =>
        mixReach(
            mixReach(
                release[side],
                reachOfHand(ready[side] ?? READY_ARMS[side], frame, side),
                side,
                leave,
            ),
            caught[side],
            side,
            arrive,
        );
    return {
        frame,
        right: hand("right"),
        left: hand("left"),
        head: mixHead(
            mixHead(release.head, ready.head, leave),
            caught.head,
            arrive,
        ),
        on: { right: false, left: false },
    };
}

/** The prep at count `t` (after -lead, up to 0): out of the position before, through the keys to the release. */
function prepPose(move: GuardMove, ctx: MoveContext, t: number): Pose {
    const track = trackPose(move.keys, t);
    // the position before gives way by the first key after the prep starts
    const first = move.keys.find((k) => k.at > -move.lead)?.at ?? 0;
    const w = smooth((t + move.lead) / (first + move.lead));
    return w < 1 ? changePose(poseOfHold(ctx.from), track, w) : track;
}

function sampleToss(
    move: GuardMove,
    air: Air,
    ctx: MoveContext,
    t: number,
): MoveSample {
    const length = playedLength(move, ctx.length);
    const counts = airCounts(move, ctx.length);
    const inAir = t > 0 && t < counts;
    const sample = (hold: Hold, on: Pose["on"]): MoveSample => ({
        hold,
        inAir,
        on,
        turnRate: inAir ? air.turns / counts : 0,
        plane: air.plane,
    });
    const posed = (pose: Pose) => sample(holdOfPose(pose, ctx.to), pose.on);
    if (t <= -move.lead) return sample(ctx.from, poseOfHold(ctx.from).on);
    if (t >= length) return sample(ctx.to, poseOfHold(ctx.to).on);
    if (t <= 0) return posed(prepPose(move, ctx, t));
    if (inAir) return posed(airPose(move, air, ctx, t, counts));
    // the settle: from the catch into the position after, by the last click
    const u = smooth((t - counts) / (length - counts));
    return posed(changePose(poseOfKey(air.catch), poseOfHold(ctx.to), u));
}

/** A blend between two poses that may both be moving: at count `x`, the two poses and how far between them. */
type Blend = (x: number) => [from: Pose, to: Pose, u: number];
/** How many points of a blend are tried to see whether a hand can stay on the piece through it. */
const BLEND_STEPS = 16;

/** Whether `side`'s hand, carried by the piece through the blend from count `start` to `end`, stays within reach. */
function staysInReach(
    blend: Blend,
    [start, end]: [number, number],
    side: Side,
): boolean {
    const lengthAt = (x: number) =>
        reachLength(changePose(...blend(x))[side], side);
    // within the arm's length, or no further than it already is at one end
    const limit = Math.max(UPPER_ARM + FOREARM, lengthAt(start), lengthAt(end));
    for (let i = 1; i < BLEND_STEPS; i++)
        if (lengthAt(start + ((end - start) * i) / BLEND_STEPS) > limit + 1e-9)
            return false;
    return true;
}

/**
 * The blend at count `t`, hand by hand. A hand the piece can carry all the
 * way within reach stays on the piece. One it would take out of reach
 * (a flag's pole dropping through the hands) lets go instead: its wrist
 * goes straight through body space from where the one pose has it to
 * where the other does, which never leaves reach when both ends are in
 * it, and it holds the piece again when the blend is over.
 */
function blendPose(blend: Blend, span: [number, number], t: number): Pose {
    const [from, to, u] = blend(t);
    const pose = changePose(from, to, u);
    for (const side of ["right", "left"] as const) {
        if (staysInReach(blend, span, side)) continue;
        pose[side] = mixReach(from[side], to[side], side, u);
        pose.on = { ...pose.on, [side]: false };
    }
    return pose;
}

/** Counts a spin takes to leave the position before it, and to reach the one after. */
const SPIN_BLEND = 0.25;
/** Half the span the spin's turn rate is measured over, counts. */
const RATE_STEP = 1 / 128;

/** How fast the loop's keys turn the piece at count `t` of the loop, turns per count. */
function loopRate(
    move: GuardMove,
    loop: number,
    plane: Plane,
    t: number,
): number {
    const at = (x: number) =>
        trackPose(move.keys, ((x % loop) + loop) % loop).frame.q;
    const step = compose(at(t + RATE_STEP), conj(at(t - RATE_STEP)));
    return turnsIn(plane, step) / (2 * RATE_STEP);
}

function sampleSpin(move: GuardMove, ctx: MoveContext, t: number): MoveSample {
    const { length } = ctx;
    const loop = move.loop ?? 0;
    const plane = move.plane ?? "toaster";
    // whole loops only, so it stops as it started; what is left of the cue it holds
    const spun = loop > 0 ? Math.floor(length / loop + 1e-9) * loop : 0;
    const spinning = t > 0 && t < spun;
    const sample = (hold: Hold, on: Pose["on"]): MoveSample => ({
        hold,
        inAir: false,
        on,
        turnRate: spinning ? loopRate(move, loop, plane, t) : 0,
        plane,
    });
    const [from, to] = [poseOfHold(ctx.from), poseOfHold(ctx.to)];
    if (t <= 0) return sample(ctx.from, from.on);
    if (t >= length) return sample(ctx.to, to.on);
    const blend = Math.min(SPIN_BLEND, length / 2);
    // the loop's pose at count `x` of the cue: standing in its first key once the whole loops are done
    const track = (x: number) =>
        trackPose(move.keys, x > 0 && x < spun ? x % loop : 0);
    let pose = track(t);
    if (t < blend)
        pose = blendPose(
            (x) => [from, track(x), smooth(x / blend)],
            [0, blend],
            t,
        );
    else if (t > length - blend)
        pose = blendPose(
            (x) => [track(x), to, smooth((x - (length - blend)) / blend)],
            [length - blend, length],
            t,
        );
    return sample(holdOfPose(pose, ctx.to), pose.on);
}

/**
 * `t` in counts from the first click, from -lead to length + 1.
 *
 * A toss of length L: from -lead to 0 it leaves `ctx.from` through the
 * prep keys to the release key; it is in the air until L - 1 - catchEarly;
 * then it settles from the catch into `ctx.to` by L and holds it. A cue
 * shorter than the toss's minimum plays at the minimum.
 *
 * A spin of length L loops its keys from 0 for as many whole loops as fit
 * in L, leaving `ctx.from` over the first quarter count and reaching
 * `ctx.to` over the last. In those two blends a hand the piece would carry
 * out of reach lets go and takes the piece again at the blend's end.
 */
export function sampleMove(
    move: GuardMove,
    ctx: MoveContext,
    t: number,
): MoveSample {
    return move.kind === "toss" && move.air
        ? sampleToss(move, move.air, ctx, t)
        : sampleSpin(move, ctx, t);
}
