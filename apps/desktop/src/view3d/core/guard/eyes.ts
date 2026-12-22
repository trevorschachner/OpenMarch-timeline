/**
 * The eyes follow a toss by its height (docs/3d/guard/README.md, "Body
 * work"). While a piece is in the air the head tips back after it: a 1,
 * which barely clears the head, lifts the chin a few degrees; a 6 or
 * higher tracks the piece up toward the top of the neck's range and back
 * down to the catch. The neck takes part of the turn so a big one bends
 * the neck rather than snapping the head back on it. Pure: no three.js.
 */
import { HEAD_UP } from "../instruments/arm";
import type { Hold } from "../instruments/holds";
import type { Vec3 } from "../instruments/mesh";
import { eased, mixHead } from "./pose";

/** Where the head's tracking is measured from: the chest's middle on the body's center line, meters. */
const TRACK_FROM: Vec3 = [0, 1.3, 0];
/** The neck's base, meters above the floor (DEF-spine.004 at bind). */
const NECK_BASE = 1.475;
/** First take: up to 35 degrees above the playing pitch, 50 degrees in all. */
export const TRACK_MAX = 35;
/**
 * How high above the neck a toss's peak must be, meters, for the head to
 * track it all the way (a rifle 6 peaks at 15 ft, 3.1 m above the neck).
 * A lower toss tracks a share: a 1 (5 ft) about a sixth, a 4 (9.5 ft) a
 * little over half.
 */
const FULL_TRACK_ABOVE = 3.0;
/** The share of the head's turn the neck takes (DEF-spine.004); the head takes the rest. */
export const NECK_TRACK_SHARE = 0.4;
/** Counts the head takes to pick the piece up after it leaves the hands. */
const PICK_UP = 0.3;
/** The nearest the piece counts as being, across the ground from the chest, meters: overhead is steep, not vertical. */
const NEAREST = 0.3;

/** How much of the full track a toss that peaks at `peak` meters above the floor gets, 0 to 1. */
export function trackShare(peak: number): number {
    const above = (peak - NECK_BASE) / FULL_TRACK_ABOVE;
    return Math.min(1, Math.max(0, 0.15 + 0.85 * above));
}

/**
 * Degrees the head tips back past its playing pitch to look at a piece
 * whose balance point is at `balance` (body space) in a toss peaking at
 * `peak` meters: the steeper above the chest the piece is, the more,
 * scaled by how high the toss goes.
 */
export function trackPitch(balance: Vec3, peak: number): number {
    const up = balance[1] - TRACK_FROM[1];
    if (up <= 0) return 0;
    const across = Math.max(
        NEAREST,
        Math.hypot(balance[0] - TRACK_FROM[0], balance[2] - TRACK_FROM[2]),
    );
    // the sine of the piece's elevation from the chest: 0 level, 1 overhead
    const steep = up / Math.hypot(up, across);
    return TRACK_MAX * trackShare(peak) * steep;
}

/**
 * The head `t` counts after a toss's release of `counts` in the air, the
 * piece's balance point at `balance`, tracking it from `release` (the head
 * as the hands let go) to `caught` (the catch position's head), on by the
 * quarter count before the catch (`early`). `ready` keeps its roll and yaw.
 */
export function trackedHead(
    release: Hold["head"],
    ready: Hold["head"],
    caught: Hold["head"],
    balance: Vec3,
    peak: number,
    t: number,
    counts: number,
    early: number,
): NonNullable<Hold["head"]> {
    const free = counts - early;
    // With no time to look up, go straight from the release to the catch.
    if (free <= 0)
        return (
            mixHead(release, caught, counts > 0 ? eased(t / counts) : 1) ??
            HEAD_UP
        );

    const lift = trackPitch(balance, peak);
    const tracking = {
        pitch: HEAD_UP.pitch + lift,
        neck: NECK_TRACK_SHARE * lift,
        roll: ready?.roll ?? 0,
        yaw: ready?.yaw ?? 0,
    };
    const pickup = Math.min(PICK_UP, free / 2);
    const turn = Math.min(0.25, free / 2);
    return mixHead(
        mixHead(release, tracking, eased(t / pickup)),
        caught,
        eased((t - (free - turn)) / turn),
    )!;
}
