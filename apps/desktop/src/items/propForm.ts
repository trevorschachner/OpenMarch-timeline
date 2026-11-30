import { PROP_FORMS, type PropForm } from "@/db-functions/items";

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

const METERS_PER_INCH = 0.0254;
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
 * How high a performer stands at `y` on a form, as a fraction of its height: all of it on a block,
 * the slope on a ramp, and on stairs a slope that meets each tread at its middle and stays on the
 * top tread from its middle back. Past either end it is the end's height.
 */
export function formHeightAt(
    form: PropForm | null,
    steps: number,
    y: number,
): number {
    if (!form) return 1;
    const fromFront = Math.min(1, Math.max(0, 0.5 - y));
    return form === "ramp" ? fromFront : Math.min(1, fromFront + 0.5 / steps);
}

/** How far a ramp's face leans back from upright, in degrees: 0 is a wall, 90 lies flat. */
export const leanDegrees = (depth: number, height: number): number =>
    (Math.atan2(depth, height) * 180) / Math.PI;

/** The depth that leans a ramp of this height back by `degrees`. */
export const depthForLean = (height: number, degrees: number): number =>
    height * Math.tan((degrees * Math.PI) / 180);
