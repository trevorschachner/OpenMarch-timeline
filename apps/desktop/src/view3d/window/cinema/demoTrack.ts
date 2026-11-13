/**
 * A demo camera track for the Director, played while the show has no camera
 * shots of its own (`storedTrack.ts`): it walks the built-in presets across
 * the show's counts.
 */
import {
    BUILTIN_PRESETS,
    shotsFromCounts,
    type CinemaPreset,
    type CinemaShot,
    type CinemaShotInCounts,
} from "@openmarch/core";

/** A new shot starts every this many counts. */
export const DEMO_SHOT_COUNTS = 16;

/**
 * The demo's shots as a count and a preset each: one every
 * {@link DEMO_SHOT_COUNTS} counts, cycling the built-in presets in their
 * order and skipping a preset on the same rig as the shot before it. A show
 * with no counts gets the first preset alone.
 *
 * @param totalCounts - how many counts the show has
 */
export function demoPresets(
    totalCounts: number,
): { count: number; preset: CinemaPreset }[] {
    const shotCount = Math.max(
        1,
        Number.isFinite(totalCounts)
            ? Math.ceil(totalCounts / DEMO_SHOT_COUNTS)
            : 1,
    );
    const shots: { count: number; preset: CinemaPreset }[] = [];
    let next = 0;
    let previousRig: string | null = null;
    while (shots.length < shotCount) {
        const preset = BUILTIN_PRESETS[next % BUILTIN_PRESETS.length];
        next++;
        const rig = JSON.stringify(preset.shot.rig);
        if (rig === previousRig) continue;
        previousRig = rig;
        shots.push({ count: shots.length * DEMO_SHOT_COUNTS, preset });
    }
    return shots;
}

/**
 * The demo track on show time ({@link demoPresets}). Each shot takes its
 * preset's transition, at the transition's default length.
 *
 * @param totalCounts - how many counts the show has
 * @param countToMs - show time of a count, in milliseconds
 */
export function demoTrack(
    totalCounts: number,
    countToMs: (count: number) => number,
): CinemaShot[] {
    const shots: CinemaShotInCounts[] = demoPresets(totalCounts).map(
        ({ count, preset }, i) => ({
            ...preset.shot,
            id: `demo-${i}-${preset.id}`,
            startCount: count,
        }),
    );
    return shotsFromCounts(shots, countToMs);
}
