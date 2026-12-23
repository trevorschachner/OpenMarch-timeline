/**
 * What the Ripple tool writes (docs/timeline/ui.md UI-29): each one undo step, run in the queue undo
 * and redo run in, and played once so you see it.
 */
import { toastTimelineError } from "@/timeline/timelineErrorMessages";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import {
    removeRipple as removeStoredRipple,
    rippleMoves,
    type RippleMoveArgs,
} from "@/db-functions/moveRipple";
import { useFieldViewStore } from "@/field/three/fieldView";
import { currentShapeField } from "@/shapes/field/shapeField";
import { sweepTolerance } from "@/pathways/orderSweep";
import { queueHistoryStep } from "@/shortcuts/handlers/historyQueue";
import { prefersReducedMotion } from "@/components/timeline/reducedMotion";
import {
    DEFAULT_RIPPLE,
    MAX_RIPPLE_COUNTS,
    MAX_RIPPLE_GAP,
} from "@/timeline/moveRipple";
import { SHOW_START_BEAT } from "@/timeline/timeMap";
import { timelineResolverSettled } from "@/timeline/timelineStore";
import { stopTimelinePlayback } from "@/timeline/timelineTransport";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import type { XY } from "./rippleSwipe";
import {
    readSwipe,
    rippleTargetRead,
    setRippleDraft,
    useRippleStore,
    type RippleDraft,
    type RippleTarget,
} from "./rippleStore";

const failure = () => tolgee.t("ripple.error", "Couldn't ripple them");

/** Settles once nothing plays: a pause lands on the frame after it's asked for */
const playbackEnded = (): Promise<void> =>
    new Promise((resolve) => {
        const over = () =>
            useTimelineSelectionStore.getState().playback === null;
        if (over()) return resolve();
        const stop = useTimelineSelectionStore.subscribe(() => {
            if (over()) done();
        });
        const late = setTimeout(() => done(), 500);
        const done = () => {
            clearTimeout(late);
            stop();
            resolve();
        };
    });

/** Stops what plays, back to where it was started from */
export const stopRipplePlayback = (): void =>
    stopTimelinePlayback(useIsPlayingStore.getState().setIsPlaying);

/** Plays the counts of a ripple once, from the count before it, then goes back to the page */
async function playRipple(range: {
    readonly start: number;
    readonly end: number;
}): Promise<void> {
    if (prefersReducedMotion()) return;
    stopRipplePlayback();
    await playbackEnded();
    const state = useTimelineSelectionStore.getState();
    if (!useRippleStore.getState().on || state.isolation) return;
    const from = Math.max(range.start - 1, SHOW_START_BEAT - 1);
    state.cue(from);
    state.setPlayback({
        kind: "preview",
        from,
        to: range.end + 1,
        once: true,
    });
    useIsPlayingStore.getState().setIsPlaying(true);
}

/**
 * Ripples performers and plays it once. Settles with who is in it, or `null` when it was refused,
 * which it says why.
 */
export async function ripplePerformers(
    args: RippleMoveArgs,
): Promise<readonly number[] | null> {
    const result = await queueHistoryStep(async () => {
        try {
            return await rippleMoves({ db, ...args });
        } catch (e) {
            toastTimelineError(e, failure());
            return null;
        }
    }, null);
    if (!result) return null;
    await timelineResolverSettled();
    // Not when the tool has gone on to another page since
    if (useRippleStore.getState().target?.box.start === args.box.start)
        void playRipple(result.ripple);
    return result.marcherIds;
}

/** A step on the field, and how near a swipe must pass someone to take them */
export function swipeReach(): {
    readonly step: number;
    readonly reach: number;
} {
    const step = currentShapeField()?.fieldProperties.pixelsPerStep ?? 12;
    return {
        step,
        reach: sweepTolerance(step, useFieldViewStore.getState().zoom),
    };
}

/**
 * Ripples whoever a swipe reached, in its order, over the page the tool is on. Performers already
 * in a ripple keep its counts. With nobody selected, `select` is given those it took, so the next
 * swipe is about them.
 */
export async function rippleBySwipe(
    swipe: readonly XY[],
    { step, reach }: { readonly step: number; readonly reach: number },
    select: (ids: readonly number[]) => void,
): Promise<void> {
    const target = await rippleTargetRead();
    const read = target && readSwipe(target, swipe, step, reach);
    if (!read) return;
    const ids = await ripplePerformers({
        box: target.box,
        order: read.steps.map((s) => s.ids),
    });
    if (ids && target.ids.length === 0) select(ids);
}

/** Puts the shown ripple's performers back in the page's move */
export function removeShownRipple(): Promise<void> {
    dropRippleDraft();
    const ripple = useRippleStore.getState().target?.ripple;
    if (!ripple) return Promise.resolve();
    stopRipplePlayback();
    return queueHistoryStep(async () => {
        try {
            await removeStoredRipple({ db, timelineId: ripple.timelineId });
        } catch (e) {
            toastTimelineError(e, failure());
        }
    }, undefined);
}

/** How long a stepped count waits for the next press before it's written */
export const RIPPLE_DRAFT_MS = 350;

let writing: ReturnType<typeof setTimeout> | null = null;

/** The counts being stepped for the ripple the tool is on; `null` when they're another's */
export const draftOf = (
    draft: RippleDraft | null,
    target: RippleTarget | null,
): RippleDraft | null =>
    draft && draft.of.timelineId === target?.ripple?.timelineId ? draft : null;

/** The counts shown for the ripple: those being stepped, or its own (`null` where they differ) */
export function shownCounts(): {
    readonly gap: number | null;
    readonly counts: number | null;
} | null {
    const { draft, target } = useRippleStore.getState();
    return draftOf(draft, target) ?? target?.ripple ?? null;
}

const LIMITS = {
    gap: { min: 0, max: MAX_RIPPLE_GAP },
    counts: { min: 1, max: MAX_RIPPLE_COUNTS },
} as const;

/** Whether the ripple's `which` can go `by` one more */
export function canStepRipple(which: "gap" | "counts", by: 1 | -1): boolean {
    const { draft: any, target } = useRippleStore.getState();
    const draft = draftOf(any, target);
    const now = shownCounts();
    if (!now || !target?.ripple) return false;
    // Everyone going together has no counts apart
    if (which === "gap" && !draft && target.ripple.order.length < 2)
        return false;
    const next = (now[which] ?? DEFAULT_RIPPLE[which]) + by;
    return next >= LIMITS[which].min && next <= LIMITS[which].max;
}

/** One count more or fewer apart, or each: shown now, and written once the presses stop */
export function stepRipple(which: "gap" | "counts", by: 1 | -1): void {
    if (!canStepRipple(which, by)) return;
    const now = shownCounts()!;
    const { draft, target } = useRippleStore.getState();
    // Counts stepped for another ripple are written for it first
    if (draft && !draftOf(draft, target)) void writeRippleDraft();
    const { timelineId, order, start } = target!.ripple!;
    const next = {
        gap: now.gap ?? DEFAULT_RIPPLE.gap,
        counts: now.counts ?? DEFAULT_RIPPLE.counts,
    };
    setRippleDraft({
        ...next,
        [which]: next[which] + by,
        of: { timelineId, order, start, box: target!.box },
    });
    if (writing) clearTimeout(writing);
    writing = setTimeout(() => void writeRippleDraft(), RIPPLE_DRAFT_MS);
}

/** Forgets a count stepped but not written yet. True when there was one */
export function dropRippleDraft(): boolean {
    if (writing) clearTimeout(writing);
    writing = null;
    if (!useRippleStore.getState().draft) return false;
    setRippleDraft(null);
    return true;
}

/**
 * Writes the counts stepped, if any, to the ripple they were stepped for: at once when the tool is
 * put away
 */
export async function writeRippleDraft(): Promise<void> {
    if (writing) clearTimeout(writing);
    writing = null;
    const { draft } = useRippleStore.getState();
    if (!draft) return;
    const { gap, counts, of } = draft;
    await ripplePerformers({
        box: of.box,
        order: of.order,
        timing: { start: of.start, gap, counts },
    });
    // The tool has read what was written, unless another press came since
    if (useRippleStore.getState().draft === draft) setRippleDraft(null);
}
