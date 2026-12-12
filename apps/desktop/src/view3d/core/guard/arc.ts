/**
 * A toss's arc: how high a piece goes for its time in the air, and the
 * path its balance point takes. Pure: no three.js.
 */
import type { Vec3 } from "../instruments/mesh";

export const G = 9.81;
/** The rise's limits, meters: about 1 ft to 20 ft. */
export const RISE_MIN = 0.3;
export const RISE_MAX = 6;
/** Times in the air are rounded to this, so tempos that are close share a baked row. */
export const AIR_BUCKET_S = 0.25;

/**
 * The last bucket: the first whose rise is `RISE_MAX` (2.25 s). Every
 * longer time in the air rises as far, so it is the same arc.
 */
const TOP_BUCKET = Math.ceil(Math.sqrt((8 * RISE_MAX) / G) / AIR_BUCKET_S);

/**
 * Seconds in the air, rounded to the bucket: never below one bucket, and
 * never above the bucket where the rise stops growing, so tosses that bake
 * the same arc share a row.
 */
export function airBucket(seconds: number): number {
    const bucket = Math.round(seconds / AIR_BUCKET_S);
    return Math.min(TOP_BUCKET, Math.max(1, bucket)) * AIR_BUCKET_S;
}

/** Rise above the straight line from release to catch: G * t² / 8, clamped. */
export function riseFor(seconds: number): number {
    const rise = (G * seconds * seconds) / 8;
    return Math.min(RISE_MAX, Math.max(RISE_MIN, rise));
}

/**
 * The balance point `u` (0 to 1) of the way through the air: on the
 * straight line from `release` to `caught`, lifted by a parabola that
 * peaks at `rise` halfway.
 */
export function arcPoint(
    release: Vec3,
    caught: Vec3,
    rise: number,
    u: number,
): Vec3 {
    const v = 1 - u;
    return [
        release[0] * v + caught[0] * u,
        release[1] * v + caught[1] * u + rise * 4 * u * v,
        release[2] * v + caught[2] * u,
    ];
}
