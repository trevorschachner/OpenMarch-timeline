/**
 * Step math for straight lines of marchers, as seen from the press box.
 *
 * Canvas axes: +x is toward side 2 and +y is toward the front sideline, so
 * "back" (away from the audience) is negative y.
 */

export type PixelPoint = { x: number; y: number };

/** Spacing between neighboring marchers, in steps. */
export type StepSpacing = {
    /** Positive is toward side 2, negative toward side 1 */
    over: number;
    /** Positive is back (away from the front sideline), negative is front */
    back: number;
    /** True when both parts are whole steps */
    clean: boolean;
};

/** An endpoint position that puts every marcher on a whole-step grid dot */
export type StepStop = PixelPoint & {
    /** Whole steps between neighboring marchers */
    spacing: { over: number; back: number };
    /** The reduced direction from the fixed end, e.g. "2:3" or "-1:2" */
    ray: string;
};

/**
 * How close to a whole step counts as on it. Positions are stored as pixels rounded
 * to a few decimals, so a whole step can read as e.g. 15.99995 steps.
 */
const EPSILON_STEPS = 1e-3;
const DEFAULT_MAX_STEPS_PER_MARCHER = 4;

const isWhole = (n: number) => Math.abs(n - Math.round(n)) < EPSILON_STEPS;

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * The spacing between neighboring marchers on a straight line, from the fixed end toward the dragged end.
 *
 * @param intervals the number of gaps between marchers on the line (marchers − 1)
 * @returns null when there are fewer than 2 marchers
 */
export function stepSpacing({
    from,
    to,
    intervals,
    pixelsPerStep,
}: {
    from: PixelPoint;
    to: PixelPoint;
    intervals: number;
    pixelsPerStep: number;
}): StepSpacing | null {
    if (intervals < 1 || pixelsPerStep <= 0) return null;
    const over = (to.x - from.x) / pixelsPerStep / intervals;
    const back = (from.y - to.y) / pixelsPerStep / intervals;
    return { over, back, clean: isWhole(over) && isWhole(back) };
}

const formatSteps = (n: number, clean: boolean) =>
    clean ? String(Math.round(Math.abs(n))) : String(+Math.abs(n).toFixed(1));

/**
 * Formats spacing like a drill writer says it, e.g. "2 to S1 · 3 back".
 * A zero part is left out, and spacing that isn't whole steps starts with "~".
 * Returns "" when both parts round to zero.
 */
export function formatStepSpacing(
    spacing: StepSpacing,
    sides: { terseLeft: string; terseRight: string },
): string {
    const { over, back, clean } = spacing;
    const parts: string[] = [];
    if (formatSteps(over, clean) !== "0")
        parts.push(
            `${formatSteps(over, clean)} to ${over < 0 ? sides.terseLeft : sides.terseRight}`,
        );
    if (formatSteps(back, clean) !== "0")
        parts.push(
            `${formatSteps(back, clean)} ${back < 0 ? "front" : "back"}`,
        );
    if (parts.length === 0) return "";
    const text = parts.join(" · ");
    return clean ? text : `~${text}`;
}

/** Whether a point sits on a whole-step grid dot, measured from the field's origin */
export function isOnStepGrid(
    point: PixelPoint,
    origin: { xPixels: number; yPixels: number },
    pixelsPerStep: number,
): boolean {
    return (
        isWhole((point.x - origin.xPixels) / pixelsPerStep) &&
        isWhole((point.y - origin.yPixels) / pixelsPerStep)
    );
}

/**
 * Every endpoint position, within the field, where all marchers on a straight line from `anchor` land on grid dots.
 * Spacing per marcher is limited to `maxStepsPerMarcher` on each axis.
 *
 * @param intervals the number of gaps between marchers on the line (marchers − 1)
 * @returns no stops when the anchor itself is off the grid or there are fewer than 2 marchers
 */
export function stepRatioStops({
    anchor,
    intervals,
    pixelsPerStep,
    origin,
    bounds,
    maxStepsPerMarcher = DEFAULT_MAX_STEPS_PER_MARCHER,
}: {
    anchor: PixelPoint;
    intervals: number;
    pixelsPerStep: number;
    origin: { xPixels: number; yPixels: number };
    bounds: { width: number; height: number };
    maxStepsPerMarcher?: number;
}): StepStop[] {
    if (intervals < 1 || pixelsPerStep <= 0) return [];
    if (!isOnStepGrid(anchor, origin, pixelsPerStep)) return [];

    const stops: StepStop[] = [];
    for (let over = -maxStepsPerMarcher; over <= maxStepsPerMarcher; over++) {
        for (
            let back = -maxStepsPerMarcher;
            back <= maxStepsPerMarcher;
            back++
        ) {
            if (over === 0 && back === 0) continue;
            const x = anchor.x + intervals * over * pixelsPerStep;
            const y = anchor.y - intervals * back * pixelsPerStep;
            if (x < 0 || x > bounds.width || y < 0 || y > bounds.height)
                continue;
            const g = gcd(Math.abs(over), Math.abs(back));
            stops.push({
                x,
                y,
                spacing: { over, back },
                ray: `${over / g}:${back / g}`,
            });
        }
    }
    return stops;
}
