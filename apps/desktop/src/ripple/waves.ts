/**
 * A ripple in waves (docs/timeline/ui.md UI-29), pure: a new wave sets off every few turns, before the
 * one ahead has reached the end, so a long line has several running down it at once. The same thing
 * is a line of squads that each ripple by fours. Nothing of it is stored: it's read back from who
 * leaves together.
 */
import { groupsOf } from "@/timeline/moveRipple";
import { sameSteps } from "./bothEnds";

type Groups = readonly (readonly number[])[];

/** The fewest turns that make two waves, of which one has two */
export const LEAST_TURNS = 3;

/** `steps` with a new wave every `every` turns: the first of each together, then the second of each */
export const inWaves = (steps: Groups, every: number | undefined): Groups =>
    every === undefined || every >= steps.length
        ? steps
        : Array.from({ length: every }, (_, turn) =>
              steps.filter((_, i) => i % every === turn).flat(),
          );

/**
 * How the line `steps` goes in waves when it leaves in the order `order`: how many at a time, and
 * how many turns each wave has. `null` when it doesn't.
 */
export function wavesRead(
    steps: Groups,
    order: Groups,
): { readonly together: number | null; readonly every: number } | null {
    const every = order.length;
    if (every < 2) return null;
    // Those of the first wave, and at least one of the next, leave first
    const most = (order[0]?.length ?? 0) - 1;
    const sizes = Array.from({ length: Math.max(0, most) }, (_, i) => i + 1);
    for (const together of [null, ...sizes]) {
        const groups = groupsOf(steps, together);
        if (groups.length > every && sameSteps(inWaves(groups, every), order))
            return { together: together === 1 ? null : together, every };
    }
    return null;
}
