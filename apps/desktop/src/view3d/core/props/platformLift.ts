/**
 * How high a performer stands (C4.5, props-spec section 5 "Platforms and obstacles"): at the top
 * of the tallest platform under their dot, stepping up or down over about half a count as the dot
 * crosses an edge, in step, with no cue. Exact foot placement on the edge is not in v1.
 *
 * The step is a ramp across the edge, `ramp` wide and centered on it: the distance a dot covers in
 * half a count at the show's step size. On the edge a performer is halfway up. Stacked platforms
 * make steps: each platform lifts from whatever is under it toward its own top. Platforms side by
 * side share the step between them: across the seam of two the same height nobody dips, and a
 * ramp's high edge meets the platform behind it with no step at all. Decks stacked edge to edge
 * step down their shared edge as one edge (`liftAt`).
 *
 * A ramp or stairs (`items.form`) is stood on along its slope: its top under a dot is the slope's
 * height there (`formHeightAt`), not its full height.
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

/** The ramped platforms performers can stand on, lowest top first. Podiums aren't among them. */
export function liftPlatforms(solids: readonly PropSolid[]): LiftPlatform[] {
    return solids
        .filter((s) => standsOnIt(s) && !isPodium(s))
        .map(toPlatform)
        .sort((a, b) => a.top - b.top);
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

/** The ring's point nearest the last dot {@link signedDistance} measured. */
let nearX = 0;
let nearZ = 0;

/**
 * How far (x, z) is inside the ring: positive inside, negative outside, 0 on an edge. Leaves the
 * ring's nearest point in {@link nearX} and {@link nearZ}.
 */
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
        const px = ax + t * dx,
            pz = az + t * dz;
        const distance = Math.hypot(x - px, z - pz);
        if (distance < nearest) {
            nearest = distance;
            nearX = px;
            nearZ = pz;
        }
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

/**
 * Per platform in reach of a dot: how far onto it the dot is (0 to 1), its top there, and which
 * way its inside lies from the dot's nearest edge.
 */
let onto = new Float64Array(8);
let tops = new Float64Array(8);
let insideX = new Float64Array(8);
let insideZ = new Float64Array(8);

/**
 * The height a performer whose dot is at (x, z) stands at: the average height under a step's
 * width (`ramp`) of ground across the nearest edge. Each platform in reach covers a share of that
 * width, from 0 half a ramp outside its edge to 1 half a ramp inside, measured from the side its
 * inside is on. The highest takes its share first; one under it takes only what it covers beyond
 * that, so platforms over each other count their overlap once and platforms side by side add up.
 * A dot crossing from one platform straight onto another goes from one top to the other with
 * nothing between, and decks stacked edge to edge step down their shared edge as one edge.
 */
export function liftAt(
    platforms: readonly LiftPlatform[],
    x: number,
    z: number,
    ramp: number,
): number {
    const half = ramp / 2;
    if (onto.length < platforms.length) {
        const room = platforms.length * 2;
        onto = new Float64Array(room);
        tops = new Float64Array(room);
        insideX = new Float64Array(room);
        insideZ = new Float64Array(room);
    }
    let reached = 0;
    // Highest first (`liftPlatforms` sorts them lowest first)
    for (let i = platforms.length - 1; i >= 0; i--) {
        const p = platforms[i];
        if (
            x < p.minX - half ||
            x > p.maxX + half ||
            z < p.minZ - half ||
            z > p.maxZ + half
        )
            continue;
        const distance = signedDistance(p.ring, x, z);
        const share = Math.min(1, 0.5 + distance / ramp);
        if (share <= 0) continue;
        // Wholly on a flat platform with nothing higher in reach: its top, the common case
        if (reached === 0 && share === 1 && !p.slope) return p.top;
        onto[reached] = share;
        tops[reached] = topAt(p, x, z);
        // Toward its inside: away from the nearest edge for a dot inside, toward it from outside.
        // On the edge itself, toward its middle, which is on the same side
        const onEdge = Math.abs(distance) < 1e-9;
        const sign = distance > 0 ? 1 : -1;
        insideX[reached] = onEdge
            ? (p.minX + p.maxX) / 2 - nearX
            : (x - nearX) * sign;
        insideZ[reached] = onEdge
            ? (p.minZ + p.maxZ) / 2 - nearZ
            : (z - nearZ) * sign;
        reached++;
    }
    let height = 0;
    // What is covered so far of the step's width, from the side the first platform's inside is
    // on (`near`) and from the other (`far`)
    let near = 0;
    let far = 0;
    let first = -1;
    while (near + far < 1 - 1e-9) {
        let highest = -1;
        for (let i = 0; i < reached; i++)
            if (onto[i] > 0 && (highest < 0 || tops[i] > tops[highest]))
                highest = i;
        if (highest < 0) break;
        const share = onto[highest];
        onto[highest] = 0;
        if (share >= 1) {
            // Under the whole width: whatever nothing higher covers
            height += (1 - near - far) * tops[highest];
            break;
        }
        if (first < 0) first = highest;
        const sameSide =
            insideX[highest] * insideX[first] +
                insideZ[highest] * insideZ[first] >=
            0;
        const covered = Math.min(share, 1 - (sameSide ? far : near));
        const before = sameSide ? near : far;
        if (covered > before) {
            height += (covered - before) * tops[highest];
            if (sameSide) near = covered;
            else far = covered;
        }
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
