/**
 * The move player: a move, a cue length and a point in counts to a `Hold`
 * (both arms' targets and the piece's frame). A bake row is this sampled
 * once per frame; the renderer puts the piece at `hold.instrument` wherever
 * the hands are, so one sample drives the arms and the piece, in the hand
 * or in the air. Pure: no three.js.
 */
import { mul, sub, unit } from "../instruments/arm";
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
    balancePoint,
    changePose,
    holdOfPose,
    mixHead,
    mixReach,
    poseOfHold,
    poseWithinArms,
    poseOfKey,
    reachOfHand,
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
const playedLength = (move: GuardMove, length: number) =>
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

/** Counts a hand takes to leave the release for the ready pose, and the ready pose for the catch. */
const HAND_COUNTS = 0.5;

/** The toss in the air at count `t` of `counts`: the hands follow through, wait ready and reach for the catch. */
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
    const reach = Math.min(HAND_COUNTS, counts / 2);
    const leave = smooth(t / reach);
    const arrive = smooth((t - (counts - reach)) / reach);
    const hand = (side: Side) =>
        mixReach(
            mixReach(
                release[side],
                reachOfHand(air.ready[side], frame, side),
                leave,
            ),
            caught[side],
            arrive,
        );
    return {
        frame,
        right: hand("right"),
        left: hand("left"),
        head: mixHead(
            mixHead(release.head, air.ready.head, leave),
            caught.head,
            arrive,
        ),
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
    const sample = (hold: Hold): MoveSample => ({
        hold,
        inAir,
        turnRate: inAir ? air.turns / counts : 0,
        plane: air.plane,
    });
    if (t <= -move.lead) return sample(ctx.from);
    if (t >= length) return sample(ctx.to);
    if (t <= 0) return sample(holdOfPose(prepPose(move, ctx, t), ctx.to));
    if (inAir)
        return sample(holdOfPose(airPose(move, air, ctx, t, counts), ctx.to));
    // the settle: from the catch into the position after, by the last click
    const u = smooth((t - counts) / (length - counts));
    const settle = changePose(poseOfKey(air.catch), poseOfHold(ctx.to), u);
    return sample(holdOfPose(settle, ctx.to));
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
    const sample = (hold: Hold): MoveSample => ({
        hold,
        inAir: false,
        turnRate: spinning ? loopRate(move, loop, plane, t) : 0,
        plane,
    });
    if (t <= 0) return sample(ctx.from);
    if (t >= length) return sample(ctx.to);
    const blend = Math.min(SPIN_BLEND, length / 2);
    const track = trackPose(move.keys, spinning ? t % loop : 0);
    const leaving = smooth(t / blend);
    const reaching = smooth((t - (length - blend)) / blend);
    // in the blends the hands may travel far along the piece (a flag's pole drops through them): keep them within arm's length
    let pose = track;
    if (leaving < 1)
        pose = poseWithinArms(changePose(poseOfHold(ctx.from), track, leaving));
    else if (reaching > 0)
        pose = poseWithinArms(changePose(track, poseOfHold(ctx.to), reaching));
    return sample(holdOfPose(pose, ctx.to));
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
 * `ctx.to` over the last. In those two blends a wrist is never further
 * from its shoulder than the arm is long.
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
