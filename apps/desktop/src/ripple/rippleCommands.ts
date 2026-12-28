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
    type RippleMoveResult,
} from "@/db-functions/moveRipple";
import { useFieldViewStore } from "@/field/three/fieldView";
import { currentShapeField } from "@/shapes/field/shapeField";
import { sweepTolerance } from "@/pathways/orderSweep";
import { queueHistoryStep } from "@/shortcuts/handlers/historyQueue";
import { prefersReducedMotion } from "@/components/timeline/reducedMotion";
import {
    atATime,
    DEFAULT_RIPPLE,
    firstCount,
    joinSteps,
    MAX_RIPPLE_COUNTS,
    MAX_RIPPLE_GAP,
    rippleWindows,
    sameOf,
    shuffleSteps,
    taughtCount,
    type RippleWindow,
} from "@/timeline/moveRipple";
import { SHOW_START_BEAT } from "@/timeline/timeMap";
import { timelineResolverSettled } from "@/timeline/timelineStore";
import { stopTimelinePlayback } from "@/timeline/timelineTransport";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { nearestTo, type XY } from "./rippleSwipe";
import {
    editWindow,
    keyOf,
    readCircle,
    readSwipe,
    rippleTargetRead,
    setRippleDraft,
    setRipplePicked,
    setRipplePlan,
    setRippleWriting,
    useRippleStore,
    type RippleDraft,
    type RipplePlan,
    type RippleTarget,
    type ShownRipple,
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

/** Ripples performers and plays it once. Settles with `null` when it was refused, which it says why. */
async function ripplePerformers(
    args: RippleMoveArgs,
): Promise<RippleMoveResult | null> {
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
    return result;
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

type Select = (ids: readonly number[]) => void;

interface Reach {
    readonly step: number;
    readonly reach: number;
}

/**
 * What the tool is about once a count stepped is written and read; `null` when it has gone to
 * another page meanwhile, where a gesture made on this one means nothing
 */
async function targetNow(): Promise<RippleTarget | null> {
    const madeOn = editWindow();
    await writeRippleDraft();
    return editWindow() === madeOn ? await rippleTargetRead() : null;
}

/**
 * Ripples whoever a swipe reached, in its order, over the page the tool is on, or picks those it
 * went round. Performers already in a ripple keep its counts, and by how many they leave. With
 * nobody selected, `select` is given those it took, so the next swipe is about them.
 */
export async function rippleBySwipe(
    swipe: readonly XY[],
    { step, reach }: Reach,
    select: Select,
): Promise<void> {
    const target = await targetNow();
    if (!target) return;
    const circled = readCircle(target, swipe, step, reach);
    if (circled) {
        pick(circled, select);
        return;
    }
    const read = readSwipe(target, swipe, step, reach);
    if (!read) return;
    const steps = read.steps.map((s) => s.ids);
    // One of a ripple alone has nobody to follow, and would only be split off it
    if (steps.flat().length === 1 && (target.ripple?.windows.size ?? 0) > 1)
        return;
    const together = togetherNow(target);
    const result = await ripplePerformers({
        box: target.box,
        order: joinSteps(steps, together),
    });
    if (!result) return;
    const { gap, counts } = result.ripple;
    setRipplePlan({
        steps,
        together,
        // Everyone in one group tells no gap
        gap: result.ripple.order.length > 1 ? gap : DEFAULT_RIPPLE.gap,
        counts,
    });
    setRipplePicked(null);
    if (target.ids.length === 0) select(result.marcherIds);
}

/** Makes the bar about `ids`' own counts */
const pick = (ids: readonly number[], select: Select): void => {
    setRipplePicked(ids);
    select(ids);
};

/** Picks whoever was clicked at `at`; on empty field, everyone in the ripple again */
export async function pickByTap(
    at: XY,
    { step, reach }: Reach,
    select: Select,
): Promise<void> {
    const target = await targetNow();
    if (!target) return;
    const id = nearestTo(at, target.at, Math.max(reach, step));
    if (id !== null) pick([id], select);
    // Performers selected before Ripple was on, and in none, stay who it's about
    else if (
        target.ripple ||
        useRippleStore.getState().picked === keyOf(target.ids)
    )
        await pickEveryone(select);
}

/** Back from those picked to the whole ripple, or to nobody when there is none */
export async function pickEveryone(select: Select): Promise<void> {
    const target = await targetNow();
    if (!target) return;
    const ripple = target.ripple ?? target.join;
    setRipplePicked(null);
    select(ripple ? membersOf(ripple, target) : []);
}

/** Those of the ripple the tool can change */
const membersOf = (ripple: ShownRipple, target: RippleTarget): number[] =>
    [...ripple.windows.keys()].filter((id) => target.at.has(id));

/** Whether the bar is about the performers selected, not their whole ripple */
const aboutPicked = (target: RippleTarget): boolean => {
    const { ids, ripple } = target;
    if (ids.length === 0) return false;
    const key = keyOf(ids);
    return (
        !ripple ||
        useRippleStore.getState().picked === key ||
        key !== keyOf(membersOf(ripple, target))
    );
};

/** What the bar's counts are for, by which a draft is told from another's */
const aboutOf = (target: RippleTarget): string | null =>
    aboutPicked(target)
        ? `picked ${target.box.start}:${keyOf(target.ids)}`
        : target.ripple
          ? `ripple ${target.ripple.timelineId}`
          : null;

/** Whether the bar can take the ripple out: of everyone, or of those picked who are in it */
export function canRemoveRipple(): boolean {
    return !!useRippleStore.getState().target?.ripple;
}

/** Puts the shown ripple's performers back in the page's move, or only those picked */
export function removeShownRipple(): Promise<void> {
    dropRippleDraft();
    const target = useRippleStore.getState().target;
    const ripple = target?.ripple;
    if (!ripple) return Promise.resolve();
    const only = aboutPicked(target) ? target.ids : undefined;
    stopRipplePlayback();
    return queueHistoryStep(async () => {
        try {
            await removeStoredRipple({
                db,
                timelineId: ripple.timelineId,
                only,
            });
        } catch (e) {
            toastTimelineError(e, failure());
        }
    }, undefined);
}

/** How long a stepped count waits for the next press before it's written */
export const RIPPLE_DRAFT_MS = 350;

let writing: ReturnType<typeof setTimeout> | null = null;

/** The counts being stepped for what the tool is about; `null` when they're another's */
export const draftOf = (
    draft: RippleDraft | null,
    target: RippleTarget | null,
): RippleDraft | null =>
    draft && target && draft.about === aboutOf(target) ? draft : null;

const ownDraft = (): RippleDraft | null => {
    const { draft, target } = useRippleStore.getState();
    return draftOf(draft, target);
};

const windowsOf = (
    { steps, together, gap, counts }: RipplePlan,
    start: number,
): Map<number, RippleWindow> =>
    rippleWindows(joinSteps(steps, together), {
        start,
        gap: gap ?? DEFAULT_RIPPLE.gap,
        counts: counts ?? DEFAULT_RIPPLE.counts,
    });

const sameWindows = (
    a: ReadonlyMap<number, RippleWindow>,
    b: ReadonlyMap<number, RippleWindow>,
): boolean =>
    a.size === b.size &&
    [...a].every(([id, w]) => {
        const o = b.get(id);
        return o?.start === w.start && o.end === w.end;
    });

/** How many of `steps` leave at once in a ripple in the order `order`, or `null` when it's another */
function groupedBy(
    steps: RipplePlan["steps"],
    order: ShownRipple["order"],
): number | null {
    const first = order[0]?.length ?? 0;
    let together = 0;
    for (let ids = 0; ids < first && together < steps.length; together++)
        ids += steps[together]!.length;
    if (together === 0) return null;
    const joined = joinSteps(steps, together);
    return joined.length === order.length &&
        joined.every((step, i) => keyOf(step) === keyOf(order[i]!))
        ? together
        : null;
}

/** How `ripple` was made: as the tool remembers, while the show still says so; else as it reads */
function planOf(ripple: ShownRipple): RipplePlan {
    const { plan, orders } = useRippleStore.getState();
    if (plan && sameWindows(windowsOf(plan, ripple.start), ripple.windows))
        return plan;
    const { gap, counts, order } = ripple;
    for (const steps of orders) {
        const together = groupedBy(steps, order);
        if (together !== null) return { steps, together, gap, counts };
    }
    return { steps: order, together: 1, gap, counts };
}

/** How many of a swipe's steps leave at once, which swiping the same ripple again keeps */
export const togetherNow = (target: RippleTarget): number =>
    target.ripple && !aboutPicked(target) ? planOf(target.ripple).together : 1;

const shownPlan = (): RipplePlan | null => {
    const { target } = useRippleStore.getState();
    if (!target?.ripple || aboutPicked(target)) return null;
    return ownDraft()?.plan ?? planOf(target.ripple);
};

/** The numbers of a whole ripple */
export type RippleCount = "together" | "gap" | "counts";

/** A whole ripple's numbers, those being stepped included; `null` ones differ */
export function shownCounts(): Readonly<
    Record<RippleCount, number | null>
> | null {
    const plan = shownPlan();
    return (
        plan && {
            together: atATime(joinSteps(plan.steps, plan.together)),
            gap: plan.gap,
            counts: plan.counts,
        }
    );
}

const steppedPlan = (
    plan: RipplePlan,
    which: RippleCount,
    by: 1 | -1,
): RipplePlan => ({
    steps: plan.steps,
    together: plan.together,
    gap: plan.gap ?? DEFAULT_RIPPLE.gap,
    counts: plan.counts ?? DEFAULT_RIPPLE.counts,
    [which]: (plan[which] ?? DEFAULT_RIPPLE[which as "gap" | "counts"]) + by,
});

/** Whether the ripple's `which` can go `by` one more */
export function canStepRipple(which: RippleCount, by: 1 | -1): boolean {
    const plan = shownPlan();
    if (!plan) return false;
    const groups = joinSteps(plan.steps, plan.together).length;
    if (which === "together") return by === 1 ? groups > 1 : plan.together > 1;
    // Everyone going together has no counts apart
    if (which === "gap" && groups < 2) return false;
    const next = steppedPlan(plan, which, by)[which]!;
    return which === "gap"
        ? next >= 0 && next <= MAX_RIPPLE_GAP
        : next >= 1 && next <= MAX_RIPPLE_COUNTS;
}

/** Whether there is an order to shuffle */
export function canShuffleRipple(): boolean {
    const plan = shownPlan();
    return (
        !!plan &&
        plan.gap !== 0 &&
        joinSteps(plan.steps, plan.together).length > 1
    );
}

/** Runs `step` once the show is read again, so it starts from the counts just written */
const whenRead = (step: () => void): void => {
    if (ownDraft() || !useRippleStore.getState().reading) step();
    else void rippleTargetRead().then((target) => target && step());
};

/** Shows counts now, and writes them once the presses stop */
function draftWindows(
    windows: ReadonlyMap<number, RippleWindow>,
    plan: RipplePlan | null,
): void {
    const { draft, target } = useRippleStore.getState();
    const about = target && aboutOf(target);
    if (!about) return;
    // Counts stepped for another ripple are written for it first
    if (draft && draft.about !== about) void writeRippleDraft();
    setRippleDraft({ windows, plan, box: target.box, about });
    if (writing) clearTimeout(writing);
    writing = setTimeout(() => void writeRippleDraft(), RIPPLE_DRAFT_MS);
}

const draftPlan = (plan: RipplePlan): void => {
    const { start } = useRippleStore.getState().target!.ripple!;
    draftWindows(windowsOf(plan, start), plan);
};

/** One more or fewer at a time, counts apart, or counts each. Counts set by hand are evened out */
export const stepRipple = (which: RippleCount, by: 1 | -1): void =>
    whenRead(() => {
        if (canStepRipple(which, by))
            draftPlan(steppedPlan(shownPlan()!, which, by));
    });

/** Deals who leaves when out at random, as many at a time and as far apart as before */
export const shuffleRipple = (random: () => number = Math.random): void =>
    whenRead(() => {
        if (!canShuffleRipple()) return;
        const plan = shownPlan()!;
        const now = windowsOf(plan, 0);
        let next = plan;
        // As it was isn't shuffled. Only a few performers come out so, and not often
        for (let i = 0; i < 20 && sameWindows(windowsOf(next, 0), now); i++)
            next = { ...plan, steps: shuffleSteps(plan.steps, random) };
        draftPlan({
            ...next,
            gap: plan.gap ?? DEFAULT_RIPPLE.gap,
            counts: plan.counts ?? DEFAULT_RIPPLE.counts,
        });
    });

/** The counts of the performers picked: the one they leave on, and the one they arrive on */
export type PickedCount = "leave" | "arrive";

/** Those picked with their counts now, a move with the page's from its first count */
const pickedWindows = (): (readonly [number, RippleWindow])[] | null => {
    const { target } = useRippleStore.getState();
    if (!target || !aboutPicked(target)) return null;
    const now = ownDraft()?.windows ?? target.ripple?.windows;
    return target.ids.flatMap((id) => {
        const w = now?.get(id) ?? target.windows.get(id);
        return w
            ? [
                  [
                      id,
                      { start: Math.max(w.start, SHOW_START_BEAT), end: w.end },
                  ] as const,
              ]
            : [];
    });
};

/**
 * What those picked leave and arrive on, as taught: arriving counts on from the page they leave
 * on, so leaving on 14 for 4 counts arrives on 18. `null` where they differ.
 */
export function shownPicked(): {
    readonly count: number;
    readonly leave: number | null;
    readonly arrive: number | null;
} | null {
    const picked = pickedWindows();
    if (!picked || picked.length === 0) return null;
    const { target } = useRippleStore.getState();
    const starts = picked.map(([, w]) => w.start);
    const first = Math.min(...starts);
    const boxes = useTimelineSelectionStore.getState().pageBoxes;
    const box =
        boxes.find((b) => first >= firstCount(b) && first < b.end) ??
        target!.box;
    const taught = (beat: number | null) =>
        beat === null ? null : taughtCount(beat, box);
    return {
        count: picked.length,
        leave: taught(sameOf(starts)),
        arrive: taught(sameOf(picked.map(([, w]) => w.end))),
    };
}

/**
 * The counts of those picked one count on, or `null` when they can't go there. Where they differ,
 * the first press brings them together: all leaving with the first, or all arriving with the last.
 * Leaving later takes the arrival along, unless they all arrive with the page: then they still do.
 */
function steppedPicked(
    which: PickedCount,
    by: 1 | -1,
): Map<number, RippleWindow> | null {
    const picked = pickedWindows();
    if (!picked || picked.length === 0) return null;
    const flag = useRippleStore.getState().target!.box.end;
    const withPage = picked.every(([, w]) => w.end === flag);
    const all = picked.map(([, w]) => w[which === "leave" ? "start" : "end"]);
    const same = sameOf(all);
    const to =
        same !== null
            ? same + by
            : which === "leave"
              ? Math.min(...all)
              : Math.max(...all);
    const next = picked.map(([id, w]): readonly [number, RippleWindow] => [
        id,
        which === "arrive"
            ? { start: w.start, end: to }
            : { start: to, end: withPage ? flag : to + w.end - w.start },
    ]);
    const fits = next.every(
        ([, { start, end }]) => start >= SHOW_START_BEAT && end > start,
    );
    return fits ? new Map(next) : null;
}

export const canStepPicked = (which: PickedCount, by: 1 | -1): boolean =>
    steppedPicked(which, by) !== null;

/** Those picked leave, or arrive, one count sooner or later. In no ripple yet, they join the page's */
export const stepPicked = (which: PickedCount, by: 1 | -1): void =>
    whenRead(() => {
        const next = steppedPicked(which, by);
        const { target } = useRippleStore.getState();
        if (!next || !target) return;
        const others =
            ownDraft()?.windows ?? (target.ripple ?? target.join)?.windows;
        // Still about them once they are all of the ripple
        setRipplePicked(target.ids);
        draftWindows(new Map([...(others ?? []), ...next]), null);
    });

/** Forgets a count stepped but not written yet. True when there was one */
export function dropRippleDraft(): boolean {
    if (writing) clearTimeout(writing);
    writing = null;
    if (!useRippleStore.getState().draft) return false;
    setRippleDraft(null);
    return true;
}

let landed: Promise<void> = Promise.resolve();

/**
 * Writes the counts stepped, if any, to the ripple they were stepped for: at once when the tool is
 * put away. Settles once they are, also when they were being written already.
 */
export function writeRippleDraft(): Promise<void> {
    if (writing) clearTimeout(writing);
    writing = null;
    const { draft, writing: now } = useRippleStore.getState();
    if (!draft || draft === now) return landed;
    setRippleWriting(draft);
    return (landed = landDraft(draft));
}

async function landDraft(draft: RippleDraft): Promise<void> {
    const { windows, plan, box } = draft;
    const result = await ripplePerformers({ box, windows });
    if (result && plan) setRipplePlan(plan);
    // The tool has read what was written, unless another press came since
    if (useRippleStore.getState().draft === draft) setRippleDraft(null);
    if (useRippleStore.getState().writing === draft) setRippleWriting(null);
}
