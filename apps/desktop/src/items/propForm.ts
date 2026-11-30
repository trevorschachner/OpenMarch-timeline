import { PROP_FORMS, type PropForm } from "@/db-functions/items";
import { METERS_PER_INCH } from "@/view3d/core/sizes/units";

/**
 * A prop's form (`items.form`, docs/3d/starter-props.md): a prop with a rectangle Outline may draw
 * in the 3D View as a ramp or stairs in place of a block. Its high edge is the Outline's back (the
 * side away from the audience before the prop is turned) and it comes down to the ground at the
 * front. A front screen is a ramp stood steep: its sloped face is the screen.
 *
 * Plain geometry in the Outline's own frame: `y` runs from -0.5 at the back to 0.5 at the front,
 * as a fraction of the depth, and heights are fractions of the Outline's height.
 */

/** The form a prop draws as: null (a block) for none, one this build doesn't know, or an Outline
 * that isn't a rectangle. */
export function propFormOf(
    form: string | null | undefined,
    outlineType: string,
): PropForm | null {
    return outlineType === "rectangle" &&
        (PROP_FORMS as readonly string[]).includes(form ?? "")
        ? (form as PropForm)
        : null;
}

/** The tallest a step rises: 8 in */
const MAX_RISE_M = 8 * METERS_PER_INCH;
/** More steps than this draw as this many: a guard for a height typed by mistake */
const MAX_STEPS = 40;

/** How many steps stairs of this height (m) have: the fewest whose rise is 8 in or less. */
export function stairSteps(heightM: number): number {
    if (!(heightM > 0)) return 1;
    // A hair under, so 16 in is two steps whatever the division's rounding
    return Math.min(
        MAX_STEPS,
        Math.max(1, Math.ceil(heightM / MAX_RISE_M - 1e-9)),
    );
}

/** A point of a form's side view: `y` from back (-0.5) to front (0.5), `h` from 0 to 1. */
export interface ProfilePoint {
    y: number;
    h: number;
}

/**
 * A form's side view as a closed polygon, from the bottom back corner up and over to the bottom
 * front: a wedge for a ramp, `steps` equal treads for stairs with the top one at full height.
 */
export function formProfile(form: PropForm, steps: number): ProfilePoint[] {
    if (form === "ramp")
        return [
            { y: -0.5, h: 0 },
            { y: -0.5, h: 1 },
            { y: 0.5, h: 0 },
        ];
    const points: ProfilePoint[] = [
        { y: -0.5, h: 0 },
        { y: -0.5, h: 1 },
    ];
    for (let i = 0; i < steps; i++) {
        const front = -0.5 + (i + 1) / steps;
        points.push({ y: front, h: (steps - i) / steps });
        points.push({ y: front, h: (steps - i - 1) / steps });
    }
    return points;
}

/**
 * How high a performer stands at `y` on a form, as a fraction of its height. On a ramp it is the
 * slope. On stairs it is the tread under the dot over the tread's front half, then a rise to the
 * next tread over its back half, so nobody stands below the tread they are on; the top tread is
 * level. Past either end it is the end's height.
 */
export function formHeightAt(form: PropForm, steps: number, y: number): number {
    const fromFront = Math.min(1, Math.max(0, 0.5 - y));
    if (form === "ramp") return fromFront;
    // Which tread from the front (0 is the lowest), and how far back along it (0 to 1)
    const tread = Math.min(steps - 1, Math.floor(fromFront * steps));
    const along = fromFront * steps - tread;
    const stepUp = tread < steps - 1 ? Math.max(0, along - 0.5) * 2 : 0;
    return (tread + 1 + stepUp) / steps;
}

/** How far a ramp's face leans back from upright, in degrees: 0 is a wall, 90 lies flat. */
export const leanDegrees = (depth: number, height: number): number =>
    (Math.atan2(depth, height) * 180) / Math.PI;

/** A screen's lean, from nearly upright to nearly flat: past these its depth stops making sense */
export const MIN_LEAN_DEGREES = 1;
export const MAX_LEAN_DEGREES = 85;

/** The depth that leans a ramp of this height back by `degrees`, kept within the lean's range. */
export const depthForLean = (height: number, degrees: number): number =>
    height *
    Math.tan(
        (Math.min(MAX_LEAN_DEGREES, Math.max(MIN_LEAN_DEGREES, degrees)) *
            Math.PI) /
            180,
    );

/**
 * Whether a prop is a screen: a ramp with height that nobody walks up (an obstacle), such as the
 * front screen starter. Its depth is then also shown as how far its face leans back.
 */
export const isScreen = (
    item: { surface_type: string | null; form: string | null },
    geometry: { outlineType: string; height: number },
): boolean =>
    geometry.height > 0 &&
    item.surface_type === "obstacle" &&
    propFormOf(item.form, geometry.outlineType) === "ramp";

/** Each item's form (`items.form`) by marcher id, for those that have one. */
export const propFormsByMarcher = (
    items: readonly { marcher_id: number; form: string | null }[],
): ReadonlyMap<number, string> =>
    new Map(
        items.flatMap((item) =>
            item.form ? [[item.marcher_id, item.form] as const] : [],
        ),
    );
