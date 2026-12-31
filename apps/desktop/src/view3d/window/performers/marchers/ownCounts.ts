/**
 * How each performer's feet go through the show's ripples: the foot each
 * count steps off on and, for a ripple quicker than one count at a time, when
 * its steps fall (`core/marchers/footwork.ts`).
 */
import { countAt, type CountClock } from "@/view3d/core/marchers/countClock";
import {
    betweenCounts,
    stepOffFeet,
    stepTimes,
    withFoot,
    type OwnWalk,
    type StepTimes,
} from "@/view3d/core/marchers/footwork";
import {
    REST_EPS,
    type FeetSettings,
    type Foot,
} from "@/view3d/core/marchers/planner";
import type { ShowPositions } from "@/view3d/positions";

/** Each performer's walks in the ripples that leave between the counts, by marcher id. */
export type QuickWalks = ReadonlyMap<number, readonly OwnWalk[]>;

/**
 * The walks of every ripple in which someone leaves or arrives partway
 * through a count, those of its performers who leave on the count included:
 * they all step off on one foot.
 */
export function quickWalks(
    ids: readonly number[],
    positions: ShowPositions | null,
    clock: CountClock,
): QuickWalks {
    const byRipple = new Map<number, { id: number; walk: OwnWalk }[]>();
    for (const id of ids)
        for (const w of positions?.ownWalks(id) ?? []) {
            const walk = {
                start: countAt(clock, w.startMs),
                end: countAt(clock, w.endMs),
            };
            const walks = byRipple.get(w.rippleId);
            if (walks) walks.push({ id, walk });
            else byRipple.set(w.rippleId, [{ id, walk }]);
        }
    const out = new Map<number, OwnWalk[]>();
    for (const walks of byRipple.values()) {
        if (!walks.some((w) => betweenCounts(w.walk))) continue;
        for (const { id, walk } of walks)
            out.set(id, [...(out.get(id) ?? []), walk]);
    }
    for (const walks of out.values()) walks.sort((a, b) => a.start - b.start);
    return out;
}

/** A performer's step-off foot per count; theirs differs from the band's in a quick ripple. */
export function performerFeet(
    bandFeet: readonly Foot[],
    walks: readonly OwnWalk[] | undefined,
    stepOffFoot: Foot,
): readonly Foot[] {
    return walks ? withFoot(bandFeet, walks, stepOffFoot) : bandFeet;
}

/** The band's step-off foot per count. */
export const bandFeet = (
    clock: CountClock,
    setStarts: readonly number[],
    stepOffFoot: Foot,
): readonly Foot[] => stepOffFeet(clock.counts, setStarts, stepOffFoot);

/**
 * A performer's steps when some fall between the counts, with the drill at
 * each; null when they all step on the counts.
 *
 * @param drill - their drill position at each count boundary, x and z interleaved
 * @param pointAt - the same at any moment of the count clock
 */
export function performerSteps(
    walks: readonly OwnWalk[] | undefined,
    drill: Float64Array,
    feet: readonly FeetSettings[] | undefined,
    pointAt: (count: number) => readonly [number, number],
): (StepTimes & { pos: Float64Array }) | null {
    const between = walks?.filter(betweenCounts) ?? [];
    if (between.length === 0) return null;
    const K = drill.length / 2 - 1;
    const steps = stepTimes(
        K,
        between,
        (k) =>
            Math.hypot(
                drill[k * 2 + 2]! - drill[k * 2]!,
                drill[k * 2 + 3]! - drill[k * 2 + 1]!,
            ) > REST_EPS,
        (k) => (feet?.[k]?.onHolds ?? "stand") !== "stand",
    );
    const pos = new Float64Array(steps.t.length * 2);
    steps.t.forEach((c, i) => {
        const [x, z] = Number.isInteger(c)
            ? [drill[c * 2]!, drill[c * 2 + 1]!]
            : pointAt(c);
        pos[i * 2] = x;
        pos[i * 2 + 1] = z;
    });
    return { ...steps, pos };
}
