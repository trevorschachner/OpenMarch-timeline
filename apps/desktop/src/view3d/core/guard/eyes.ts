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

/** Where the head's tracking is measured from: the chest's middle on the body's center line, meters. */
const TRACK_FROM: Vec3 = [0, 1.3, 0];
/** The neck's base, meters above the floor (DEF-spine.004 at bind). */
const NECK_BASE = 1.475;
/**
 * The most the head tips back above its playing 15 degrees, degrees: 50 in
 * all, inside a standing performer's comfortable range (about 60 to 70 of
 * neck extension), so it never looks like the head is thrown back.
 */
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
    const ease = (u: number) => {
        const x = Math.min(1, Math.max(0, u));
        return x * x * (3 - 2 * x);
    };
    type Turn = NonNullable<Hold["head"]>;
    const r: Turn = release ?? HEAD_UP;
    const c: Turn = caught ?? HEAD_UP;
    const w: Turn = ready ?? HEAD_UP;
    const free = Math.max(0, counts - early);
    // in from the release over the pick-up, out to the catch's head by the hands' quarter count
    const turn = Math.min(0.25, free / 2);
    const inW = free > 0 ? ease(t / Math.min(PICK_UP, free / 2)) : 1;
    const outW =
        free > 0 ? ease((t - (free - turn)) / turn) : ease(t / counts);
    const lift = trackPitch(balance, peak) * (free > 0 ? 1 : 0);
    const base = (k: "roll" | "yaw") => {
        const a = r[k] ?? 0;
        const mid = a + ((w[k] ?? 0) - a) * inW;
        return mid + ((c[k] ?? 0) - mid) * outW;
    };
    const from = r.pitch + (HEAD_UP.pitch + lift - r.pitch) * inW;
    const pitch = from + (c.pitch - from) * outW;
    const neck =
        NECK_TRACK_SHARE * Math.max(0, pitch - HEAD_UP.pitch) * inW * (1 - outW);
    return { pitch, roll: base("roll"), yaw: base("yaw"), neck };
}
