/**
 * How high a performer stands (C4.5, props-spec section 5 "Platforms and obstacles"): at the top
 * of the tallest platform under their dot, stepping up or down over about half a count as the dot
 * crosses an edge, in step, with no cue. Exact foot placement on the edge is not in v1.
 *
 * The step is a ramp across the edge, `ramp` wide and centered on it: the distance a dot covers in
 * half a count at the show's step size. On the edge a performer is halfway up. Stacked platforms
 * make steps: each platform lifts from whatever is under it toward its own top.
 *
 * A ramp or stairs (`items.form`) is stood on along its slope: its top under a dot is the slope's
 * height there (`formHeightAt`), not its full height. Where its high edge meets a platform at
 * least as high, the two overlap by half a step (`liftPlatforms`), so a performer walking off the
 * top onto the platform stays within a sixteenth of its height of it rather than dipping a
 * quarter of the way down, as two platforms side by side still do at their seam.
 *
 * A podium is not a ramp: a performer whose dot is on it, or within {@link PODIUM_REACH} of it,
 * stands on its deck at the stand point, exactly (`writePodiumStands`).
 *
 * Plain TypeScript only, and the per-frame path allocates nothing.
 */
import type { PropSolid } from "./propLayout";
import type { PropForm } from "@/db-functions/items";
import { formHeightAt, stairSteps } from "@/items/propForm";
import { podiumHeading } from "../pit/pitModels";

/** A platform as the lift reads it: its Outline as flat x, z pairs, its top and its bounds. */
export interface LiftPlatform {
    /** x0, z0, x1, z1, … */
    readonly ring: Float64Array;
    /** Its top: for a ramp or stairs, the top of its high edge */
    readonly top: number;
    /** A ramp or stairs: where its slope runs, to find its top under a dot */
    readonly slope?: {
        readonly form: PropForm;
        readonly steps: number;
        /** From its underside up to its high edge, in meters */
        readonly rise: number;
        /** Its center, and the turn of its Outline as a cosine and sine */
        readonly cx: number;
        readonly cz: number;
        readonly cos: number;
        readonly sin: number;
        /** Back to front, in meters */
        readonly depth: number;
    };
    readonly minX: number;
    readonly maxX: number;
    readonly minZ: number;
    readonly maxZ: number;
}

/** A podium as the lift reads it: a platform with the point its performer stands on. */
export interface LiftPodium extends LiftPlatform {
    /** Where the performer stands, in world meters */
    readonly standX: number;
    readonly standZ: number;
    /** Its center, front to back */
    readonly centerZ: number;
}

/** How far outside a podium's footprint a dot still puts its performer on the podium (m): 1 ft. */
export const PODIUM_REACH = 0.3048;

/**
 * The Feet clip a performer holds while standing on a podium, by its base name (before the height
 * class suffix): om-pose's second position, feet about shoulder width apart and the toes turned out
 * a little, a conductor's stance. Where it isn't baked yet they stand at attention.
 */
export const PODIUM_CLIP = "second";

const isPodium = (s: PropSolid) => s.facesAcross === true;

const standsOnIt = (s: PropSolid) =>
    s.surface === "platform" && s.closed && s.height > 0;

/** How far behind a slope's high edge a platform is looked for (m) */
const BEHIND = 0.05;
/** A platform this much lower than a slope's high edge still counts as meeting it (m) */
const MEETS = 0.02;

/**
 * The ramped platforms performers can stand on, lowest top first. Podiums aren't among them.
 *
 * @param overlap how far a ramp's or stairs' high edge reaches under a platform it meets, in
 *   meters: half the step's width (`liftAt`'s `ramp`), or 0 for none
 */
export function liftPlatforms(
    solids: readonly PropSolid[],
    overlap = 0,
): LiftPlatform[] {
    const platforms = solids
        .filter((s) => standsOnIt(s) && !isPodium(s))
        .map(toPlatform);
    return platforms
        .map((p) => (overlap > 0 ? reachingUnder(p, platforms, overlap) : p))
        .sort((a, b) => a.top - b.top);
}

/**
 * A ramp or stairs whose high edge meets another platform at least as high, with its footprint
 * reaching `overlap` further back, under that platform; any other platform as it is. A slope with
 * nothing behind its high edge keeps its own edge, so nobody hovers behind it.
 */
function reachingUnder(
    p: LiftPlatform,
    platforms: readonly LiftPlatform[],
    overlap: number,
): LiftPlatform {
    const slope = p.slope;
    if (!slope) return p;
    // The way from the Outline's middle to its back, turned as `footprintOf` turns it
    const backX = slope.sin;
    const backZ = -slope.cos;
    const behind = slope.depth / 2 + BEHIND;
    const x = slope.cx + backX * behind;
    const z = slope.cz + backZ * behind;
    const met = platforms.some(
        (q) =>
            q !== p &&
            q.top >= p.top - MEETS &&
            signedDistance(q.ring, x, z) >= 0,
    );
    if (!met) return p;
    const ring = Float64Array.from(p.ring);
    let { minX, maxX, minZ, maxZ } = p;
    for (let i = 0; i < ring.length; i += 2) {
        // The back corners: behind the middle in the Outline's own frame
        const y =
            -(ring[i] - slope.cx) * slope.sin +
            (ring[i + 1] - slope.cz) * slope.cos;
        if (y >= 0) continue;
        ring[i] += backX * overlap;
        ring[i + 1] += backZ * overlap;
        minX = Math.min(minX, ring[i]);
        maxX = Math.max(maxX, ring[i]);
        minZ = Math.min(minZ, ring[i + 1]);
        maxZ = Math.max(maxZ, ring[i + 1]);
    }
    return { ...p, ring, minX, maxX, minZ, maxZ };
}

/** The podiums performers can stand on, as {@link writePodiumStands} reads them. */
export function liftPodiums(solids: readonly PropSolid[]): LiftPodium[] {
    return solids
        .filter((s) => standsOnIt(s) && isPodium(s))
        .map((s) => ({
            ...toPlatform(s),
            standX: s.standPoint?.x ?? s.center.x,
            standZ: s.standPoint?.z ?? s.center.z,
            centerZ: s.center.z,
        }));
}

function toPlatform(s: PropSolid): LiftPlatform {
    const ring = new Float64Array(s.outline.length * 2);
    let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity;
    s.outline.forEach((p, i) => {
        ring[i * 2] = p.x;
        ring[i * 2 + 1] = p.z;
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z);
        maxZ = Math.max(maxZ, p.z);
    });
    const radians = ((s.geometry.rotation ?? 0) * Math.PI) / 180;
    return {
        ring,
        top: s.base + s.height,
        // Always written, so every platform has one shape for the per-performer loop
        slope:
            s.form && s.geometry.depth > 0
                ? {
                      form: s.form,
                      steps: stairSteps(s.height),
                      rise: s.height,
                      cx: s.center.x,
                      cz: s.center.z,
                      cos: Math.cos(radians),
                      sin: Math.sin(radians),
                      depth: s.geometry.depth,
                  }
                : undefined,
        minX,
        maxX,
        minZ,
        maxZ,
    };
}

/** How far (x, z) is inside the ring: positive inside, negative outside, 0 on an edge. */
function signedDistance(ring: Float64Array, x: number, z: number): number {
    let inside = false;
    let nearest = Infinity;
    const n = ring.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
        const ax = ring[i * 2],
            az = ring[i * 2 + 1],
            bx = ring[j * 2],
            bz = ring[j * 2 + 1];
        // The edge crosses the point's row, to the point's right (even-odd rule)
        const aAbove = az > z;
        const bAbove = bz > z;
        if (aAbove !== bAbove && x < ((bx - ax) * (z - az)) / (bz - az) + ax)
            inside = !inside;
        const dx = bx - ax,
            dz = bz - az;
        const length2 = dx * dx + dz * dz;
        const t =
            length2 > 0
                ? Math.min(
                      1,
                      Math.max(0, ((x - ax) * dx + (z - az) * dz) / length2),
                  )
                : 0;
        nearest = Math.min(
            nearest,
            Math.hypot(x - (ax + t * dx), z - (az + t * dz)),
        );
    }
    return inside ? nearest : -nearest;
}

/** The platform's top under (x, z): its slope's height there for a ramp or stairs. */
function topAt(p: LiftPlatform, x: number, z: number): number {
    const slope = p.slope;
    if (!slope) return p.top;
    // The dot in the Outline's own frame, back (-0.5) to front (0.5), as `footprintOf` turns it
    const y =
        (-(x - slope.cx) * slope.sin + (z - slope.cz) * slope.cos) /
        slope.depth;
    return p.top - slope.rise * (1 - formHeightAt(slope.form, slope.steps, y));
}

/** The height a performer whose dot is at (x, z) stands at. */
export function liftAt(
    platforms: readonly LiftPlatform[],
    x: number,
    z: number,
    ramp: number,
): number {
    const half = ramp / 2;
    let height = 0;
    for (const p of platforms) {
        if (
            p.top <= height ||
            x < p.minX - half ||
            x > p.maxX + half ||
            z < p.minZ - half ||
            z > p.maxZ + half
        )
            continue;
        const top = topAt(p, x, z);
        if (top <= height) continue;
        const along = Math.min(
            1,
            Math.max(0, 0.5 + signedDistance(p.ring, x, z) / ramp),
        );
        height += (top - height) * along;
    }
    return height;
}

/** Writes each performer's lift into `out`: 0 for one that isn't placed. */
export function writeLifts(
    platforms: readonly LiftPlatform[],
    xz: Float32Array,
    placed: Uint8Array,
    ramp: number,
    out: Float32Array,
): void {
    for (let i = 0; i < out.length; i++)
        out[i] =
            placed[i] && platforms.length > 0
                ? liftAt(platforms, xz[i * 2], xz[i * 2 + 1], ramp)
                : 0;
}

/**
 * Stands each placed performer whose dot is on a podium's footprint, or within
 * {@link PODIUM_REACH} outside it, on that podium (docs/3d/instruments.md §6): replaces their
 * position in `xz` with the podium's stand point, their lift in `lift` with its deck (its base
 * plus its standing height, exactly, with no ramp), and their heading in `headings` with one
 * facing the band across the field: the back sideline from a podium in front of the field, the
 * audience from one behind it. Of podiums in reach, the one whose stand point is nearest wins.
 * Everyone else keeps what they had.
 *
 * Render-only: `xz` is the frame's buffer, not the stored drill. Call it after the ramped lifts
 * and before anything is drawn at the feet, so the body, instrument, silks and plumes all follow.
 * The step onto the podium is instant as the dot comes into reach; there's no climb in v1.
 *
 * @param fieldCenterZ the field's front-to-back midpoint, in world meters
 */
export function writePodiumStands(
    podiums: readonly LiftPodium[],
    xz: Float32Array,
    placed: Uint8Array,
    fieldCenterZ: number,
    lift: Float32Array,
    headings: Float32Array,
): void {
    if (podiums.length === 0) return;
    for (let i = 0; i < lift.length; i++) {
        if (!placed[i]) continue;
        const on = podiumAt(podiums, xz[i * 2], xz[i * 2 + 1]);
        if (!on) continue;
        xz[i * 2] = on.standX;
        xz[i * 2 + 1] = on.standZ;
        lift[i] = on.top;
        headings[i] = podiumHeading(on.centerZ, fieldCenterZ);
    }
}

/**
 * The podium a dot at (x, z) puts its performer on: of those whose footprint it is on, or within
 * {@link PODIUM_REACH} outside, the one whose stand point is nearest. Null when none.
 */
function podiumAt(
    podiums: readonly LiftPodium[],
    x: number,
    z: number,
): LiftPodium | null {
    let on: LiftPodium | null = null;
    let nearest = Infinity;
    for (const p of podiums) {
        if (
            x < p.minX - PODIUM_REACH ||
            x > p.maxX + PODIUM_REACH ||
            z < p.minZ - PODIUM_REACH ||
            z > p.maxZ + PODIUM_REACH ||
            signedDistance(p.ring, x, z) < -PODIUM_REACH
        )
            continue;
        const d = Math.hypot(x - p.standX, z - p.standZ);
        if (d < nearest) {
            nearest = d;
            on = p;
        }
    }
    return on;
}

/**
 * Writes into `out`, per performer placed at `xz`, 1 if their dot puts them on a podium (as
 * {@link writePodiumStands} would stand them there) and 0 if not, so they can hold
 * {@link PODIUM_CLIP} while they're on it. Allocates nothing.
 */
export function writeOnPodiums(
    podiums: readonly LiftPodium[],
    xz: Float32Array,
    placed: Uint8Array,
    out: Uint8Array,
): void {
    for (let i = 0; i < out.length; i++)
        out[i] =
            placed[i] &&
            podiums.length > 0 &&
            podiumAt(podiums, xz[i * 2], xz[i * 2 + 1])
                ? 1
                : 0;
}
