/**
 * What the Ripple tool writes (docs/timeline/ui.md UI-29): each one undo step, run in the queue undo
 * and redo run in, and played once so you see it.
 */
import { toastTimelineError } from "@/timeline/timelineErrorMessages";
import { toast } from "sonner";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import {
    readRippleCandidates,
    removeRipple as removeStoredRipple,
    rippleMoves,
    type RippleMoveArgs,
    type RippleMoveResult,
} from "@/db-functions/moveRipple";
import { useFieldViewStore } from "@/field/three/fieldView";
import { currentShapeField } from "@/shapes/field/shapeField";
import { orderAfterSweep, sweepTolerance } from "@/pathways/orderSweep";
import { queueHistoryStep } from "@/shortcuts/handlers/historyQueue";
import { prefersReducedMotion } from "@/components/timeline/reducedMotion";
import {
    readRipple,
    atATime,
    DEFAULT_RIPPLE,
    firstCount,
    gapWithin,
    groupsOf,
    MAX_RIPPLE_COUNTS,
    MAX_RIPPLE_GAP,
    nextGap,
    onTick,
    rippleWindows,
    sameOf,
    shuffleSteps,
    steppedGap,
    taughtCount,
    turnOf,
    type AtOnce,
    type RippleWindow,
} from "@/timeline/moveRipple";
import { SHOW_START_BEAT } from "@/timeline/timeMap";
import { timelineResolverSettled } from "@/timeline/timelineStore";
import { stopTimelinePlayback } from "@/timeline/timelineTransport";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import {
    useTimelineSelectionStore,
    type PageBox,
} from "@/stores/TimelineSelectionStore";
import {
    atLeast,
    boxRound,
    boxTaking,
    inBox,
    levelOf,
    padded,
    runsThrough,
    sweepSteps,
    type Box,
} from "./rippleBox";
import { loopedBy, nearestTo, straightened, type XY } from "./rippleLoop";
import { reversedWindows } from "./rippleOrder";
import {
    endsRead,
    fromBothEnds,
    LEAST_GROUPS,
    meetFor,
    meetingSpots,
    middlesOf,
    partsOf,
    sameSteps,
    waitOf,
    type MeetingSpot,
} from "./bothEnds";
import { atOnceIn, eachIn, linesOf, linesRead } from "./eachLine";
import { inWaves, LEAST_TURNS, wavesRead } from "./waves";
import {
    closeRipple,
    editWindow,
    keyOf,
    membersOf,
    rippleSweepBegun,
    rippleTargetRead,
    setRippleDraft,
    setRipplePicked,
    setRipplePlan,
    setRippleWriting,
    showRipple,
    threadAbout,
    useRippleStore,
    type RippleDraft,
    type RippleDrag,
    type RipplePlan,
    type RipplePull,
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

/** How long a ripple waits for the tool to read it before it plays all the same, in ms */
const READ_FIRST_MS = 1_000;

/**
 * Settles once the tool shows the ripple just written. Playing slows that read down, and on a slow
 * machine the bar and the box would tell of the one before until it's over.
 */
const rippleShown = ({ windows }: RippleMoveResult["ripple"]): Promise<void> =>
    new Promise((resolve) => {
        const over = () => {
            const { on, target } = useRippleStore.getState();
            const shown = target?.ripple?.windows;
            return (
                !on ||
                (shown?.size === windows.size &&
                    [...windows].every(([id, w]) => {
                        const now = shown.get(id);
                        return now?.start === w.start && now.end === w.end;
                    }))
            );
        };
        if (over()) return resolve();
        const stop = useRippleStore.subscribe(() => {
            if (over()) done();
        });
        const late = setTimeout(() => done(), READ_FIRST_MS);
        const done = () => {
            clearTimeout(late);
            stop();
            resolve();
        };
    });

/** The last ripple asked to play: one asked for while another waits takes its place */
let playing: RippleMoveResult["ripple"] | null = null;

/** Plays the counts of a ripple once, from the count before it, then goes back to the page */
async function playRipple(range: RippleMoveResult["ripple"]): Promise<void> {
    if (prefersReducedMotion()) return;
    playing = range;
    const madeOn = editWindow();
    const before = useTimelineSelectionStore.getState().playback;
    stopRipplePlayback();
    await playbackEnded();
    await rippleShown(range);
    const state = useTimelineSelectionStore.getState();
    const { on, drag, sweep, meeting } = useRippleStore.getState();
    const drawing = drag || meeting || sweep?.pointer || rippleSweepBegun();
    // Not over what is being drawn or played next, nor on another page
    if (!on || drawing || state.isolation) return;
    if (state.playback && state.playback !== before) return;
    if (playing !== range || editWindow() !== madeOn) return;
    const from = Math.max(Math.floor(range.start) - 1, SHOW_START_BEAT - 1);
    state.cue(from);
    state.setPlayback({
        kind: "preview",
        from,
        to: Math.ceil(range.end) + 1,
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

/** A step in field units, and how near a click must be to someone to pick them */
export interface RippleReach {
    readonly step: number;
    readonly reach: number;
}

export function rippleReach(): RippleReach {
    const step = currentShapeField()?.fieldProperties.pixelsPerStep ?? 12;
    return {
        step,
        reach: sweepTolerance(step, useFieldViewStore.getState().zoom),
    };
}

type Select = (ids: readonly number[]) => void;

/**
 * What the tool is about once a count stepped is written and read; `null` when it has gone to
 * another page meanwhile, where a gesture made on this one means nothing
 */
async function targetNow(): Promise<RippleTarget | null> {
    const madeOn = editWindow();
    await writeRippleDraft();
    return editWindow() === madeOn ? await rippleTargetRead() : null;
}

/** Does what was drawn on the field: a box, a shape, or one turned or pulled across */
export async function finishRippleDrag(
    drag: RippleDrag,
    step: number,
    select: Select,
): Promise<void> {
    if (drag.kind === "pull") return await rippleByPull(drag, step, select);
    if (drag.kind === "turn")
        return showRipple({ drawn: { ...drag.shape, on: editWindow() } });
    const target = await targetNow();
    if (!target) return;
    if (drag.kind === "box") boxThem(target, drag.box, step, select);
    else shapeThem(target, drag.points, step, select);
}

/** Picks whoever a shape drawn by hand goes round, and keeps it over two or more to pull across them */
function shapeThem(
    target: RippleTarget,
    points: readonly XY[],
    step: number,
    select: Select,
): void {
    const ids = loopedBy(points, target.at);
    if (ids.length === 0) return;
    // Without the hand's wobble, which would send a rank off raggedly
    const outline = straightened(points, step * LEVEL_STEPS);
    if (outline.length < 3) return;
    const at = new Map(ids.map((id) => [id, target.at.get(id)!]));
    // Straightened, it may cut someone off at its very edge
    const box = boxRound([...outline, ...at.values()], 0)!;
    showRipple({
        drawn: ids.length > 1 ? { box, at, outline, on: editWindow() } : null,
    });
    pick(ids, select);
}

/** A box less than this across was drawn along a line, not round it */
const LEAST_BOX_STEPS = 2;

/** A box takes in whoever it comes this near: it touches their dot, as one begun on a performer does */
const TOUCH_STEPS = 0.4;

/** Selects whoever `box` is drawn over, and keeps it over them. Over nobody it changes nothing */
function boxThem(
    target: RippleTarget,
    box: Box,
    step: number,
    select: Select,
): void {
    const least = step * LEAST_BOX_STEPS;
    const near = step * TOUCH_STEPS;
    const over = padded(atLeast(box, least), near);
    const at = new Map([...target.at].filter(([, p]) => inBox(over, p)));
    if (at.size === 0) return;
    const drawn =
        box.right - box.left >= least && box.bottom - box.top >= least;
    showRipple({
        drawn: drawn
            ? { box: boxTaking(box, [...at.values()]), at, on: editWindow() }
            : null,
    });
    setRipplePicked(null);
    select([...at.keys()]);
}

/** How far apart along the way the marker goes performers still are level with each other, in steps */
export const LEVEL_STEPS = 0.5;

/** What a ripple given a new order keeps. Everyone in one group tells no gap, and it starts even */
const countsKept = (ripple: ShownRipple | null) => {
    const { inAll, ends, atOnce, every } = (ripple && planOf(ripple)) ?? {};
    return {
        gap:
            (ripple && ripple.order.length > 1 ? ripple.gap : null) ??
            DEFAULT_RIPPLE.gap,
        counts: Math.round(ripple?.counts ?? DEFAULT_RIPPLE.counts),
        ...(atOnce === undefined ? {} : { atOnce }),
        ...(inAll === undefined ? {} : { inAll }),
        ...(ends === undefined ? {} : { ends: { meet: ends.meet } }),
        ...(every === undefined ? {} : { every }),
    };
};

/** Who goes together along each line `plan` tells, from one end to the other: one line, mostly */
const alongLines = ({
    steps,
    lines,
    together,
}: Pick<RipplePlan, "steps" | "lines" | "together">): RipplePlan["steps"][] =>
    (lines ?? [steps]).map((line) => groupsOf(line, together));

/** As `alongLines`, all of the lines in one */
const alongLine = (plan: RipplePlan): RipplePlan["steps"] =>
    alongLines(plan).flat();

/** How many leave at a time along each line; `null` where it differs */
const togetherIn = (plan: RipplePlan): number | null => {
    // A line that goes all at once is the last few of itself, and tells nothing while another does
    const long = alongLines(plan).filter((groups) => groups.length > 1);
    if (long.length > 0) return sameOf(long.map((g) => atATime(g) ?? NaN));
    return Math.max(...alongLine(plan).map((ids) => ids.length));
};

/** Whether `plan` goes from both ends of its line, or of a line of several */
const hasBothEnds = (plan: RipplePlan): boolean =>
    plan.ends !== undefined &&
    alongLines(plan).some((groups) => groups.length >= LEAST_GROUPS);

/** Who leaves together in one wave through everyone, in the order they leave */
const oneWave = (plan: LeavingPlan): RipplePlan["steps"] =>
    plan.lines
        ? atOnceIn(alongLines(plan).map((l) => fromBothEnds(l, plan.ends)))
        : fromBothEnds(alongLines(plan).flat(), plan.ends);

/** What of a plan tells who leaves together */
type LeavingPlan = Pick<
    RipplePlan,
    "steps" | "lines" | "together" | "ends" | "every"
>;

/** Who leaves together in the ripple `plan` tells, in the order they leave */
const leavingIn = (plan: LeavingPlan): RipplePlan["steps"] =>
    inWaves(oneWave(plan), plan.every);

/** `plan` with the lines `lines` going at once, each in the order it has now */
const withLines = (
    plan: RipplePlan,
    lines: readonly (readonly number[])[],
): RipplePlan => ({
    ...plan,
    lines: eachIn(lines, plan.lines?.flat() ?? plan.steps),
    eachLine: true,
});

/** `plan` with its counts apart worked out again where the counts in all hold (`inAll`) */
function fitted(plan: RipplePlan): RipplePlan {
    const groups = leavingIn(plan).length;
    if (plan.inAll === undefined || plan.counts === null || groups < 2)
        return plan;
    return {
        ...plan,
        gap: gapWithin(plan.inAll, { counts: plan.counts, groups }),
    };
}

/** What a drag makes: how, and who leaves when */
interface Made {
    readonly plan: RipplePlan;
    readonly windows: ReadonlyMap<number, RippleWindow>;
}

/**
 * What the order drawn through performers makes: as Set order has it, those it went through, then of
 * a ripple, or of those selected, the rest in the order they had; of anyone else, just those the line
 * goes through. `null` until it has gone through two.
 */
export function threadedRipple(
    picked: readonly number[],
    target: RippleTarget,
): Made | null {
    const first = picked[0];
    if (first === undefined || picked.length < 2) return null;
    const { ids, ripple } = threadAbout(target, first);
    const known = ripple && planOf(ripple);
    const had = known
        ? (known.lines ? leavingIn(known) : known.steps)
              .flat()
              .filter((id) => ids.includes(id))
        : target.ids.includes(first)
          ? (target.suggested?.flat() ?? ids)
          : [];
    const order = orderAfterSweep({
        picked,
        before: had,
        selected: [...picked, ...had],
    });
    const together =
        known &&
        (known.gap === null ? atATime(ripple.order) : togetherIn(known));
    const start = (ripple ?? target.ripple)?.start ?? firstCount(target.box);
    const plan = fitted({
        steps: order.map((id) => [id]),
        together: together !== null && together > 1 ? together : null,
        ...countsKept(ripple),
        drawn: true,
    });
    return { plan, windows: windowsOf(plan, start) };
}

/** What `pull` makes of the ripple `target` is about, or of a new one: who leaves when */
export function pulledRipple(
    pull: RipplePull,
    target: RippleTarget,
    step: number,
): Made {
    const { ripple, box } = target;
    const { at } = pull.shape;
    const start = ripple?.start ?? firstCount(box);
    const steps = sweepSteps(
        pull.sweep,
        at,
        levelOf(pull.shape, step * LEVEL_STEPS),
    );
    const kept = countsKept(ripple);
    const lines = goesAtOnceStill(target) ? linesOf(at) : null;
    const across = { ...kept, steps, together: togetherNow(target) };
    // Rings go as whole rings, from one point
    const plan = fitted(
        pull.shape.center
            ? { ...kept, steps, together: null, ends: undefined, rings: true }
            : lines
              ? withLines(across, lines)
              : across,
    );
    return { plan, windows: windowsOf(plan, start) };
}

/**
 * Ripples whoever is in the box in the order a side pulled across it hits them, the rest of the way
 * across too when it's let go early. Those already in a ripple keep its counts, and how many leave
 * at a time. A side put back where it was does nothing.
 */
async function rippleByPull(
    pull: RipplePull,
    step: number,
    select: Select,
): Promise<void> {
    if (pull.hits.size === 0) return;
    const target = await targetNow();
    if (!target) return;
    // One of a ripple alone has nobody to follow, and would only be split off it
    if (pull.shape.at.size === 1 && (target.ripple?.windows.size ?? 0) > 1)
        return;
    const { shape, side } = pull;
    showRipple({ swept: { shape, side, on: editWindow() } });
    await rippleAsMade(target, pulledRipple(pull, target, step), select);
}

/** Ripples performers in the order drawn through them */
export async function rippleByThread(
    picked: readonly number[],
    select: Select,
): Promise<void> {
    if (picked.length < 2) return;
    const target = await targetNow();
    const made = target && threadedRipple(picked, target);
    if (!made) return;
    showRipple({ swept: null });
    await rippleAsMade(target, made, select);
}

/** Writes what a drag made, and makes the tool about everyone in it */
async function rippleAsMade(
    target: RippleTarget,
    { plan, windows }: Made,
    select: Select,
): Promise<void> {
    const result = await ripplePerformers({
        box: target.box,
        order: leavingIn(plan),
        timing: {
            start: Math.min(...[...windows.values()].map((w) => w.start)),
            gap: plan.gap ?? DEFAULT_RIPPLE.gap,
            counts: plan.counts ?? DEFAULT_RIPPLE.counts,
            ...(plan.atOnce ? { atOnce: plan.atOnce } : {}),
        },
    });
    if (!result) return;
    setRipplePlan(plan);
    setRipplePicked(null);
    if (keyOf(result.marcherIds) !== keyOf(target.ids))
        select(result.marcherIds);
}

/** The order suggested for the performers selected, while orders are drawn; `null` once they ripple */
export function shownSuggestion(): RipplePlan["steps"] | null {
    const { target, way, draft } = useRippleStore.getState();
    return way === "order" && target && !target.ripple && !draft
        ? target.suggested
        : null;
}

/** The ripple the order suggested makes */
const suggestedPlan = (steps: RipplePlan["steps"]): RipplePlan => ({
    steps,
    together: null,
    ...countsKept(null),
    drawn: true,
});

/** Who would leave when in the order suggested */
export function suggestedWindows(): ReadonlyMap<number, RippleWindow> {
    const { target } = useRippleStore.getState();
    const steps = shownSuggestion();
    return target && steps
        ? windowsOf(suggestedPlan(steps), firstCount(target.box))
        : new Map();
}

/** Ripples the performers selected in the order suggested */
export async function rippleInOrder(select: Select): Promise<void> {
    const target = await targetNow();
    const steps = target && shownSuggestion();
    if (!steps) return;
    const plan = suggestedPlan(steps);
    const windows = windowsOf(plan, firstCount(target.box));
    showRipple({ swept: null });
    await rippleAsMade(target, { plan, windows }, select);
}

/** Makes the bar about `ids`' own counts */
const pick = (ids: readonly number[], select: Select): void => {
    setRipplePicked(ids);
    select(ids);
};

/** Picks whoever was clicked at `at`; on empty field, nobody */
export async function pickByTap(
    at: XY,
    { step, reach }: RippleReach,
    select: Select,
): Promise<void> {
    const target = await targetNow();
    if (!target) return;
    const id = nearestTo(at, target.at, Math.max(reach, step));
    if (id !== null) pick([id], select);
    else await pickNobody(select);
}

/** A click on empty field: everyone in the ripple again */
export async function pickNobody(select: Select): Promise<void> {
    const target = await targetNow();
    if (!target) return;
    // Performers selected before Ripple was on, and in none, stay who it's about
    if (target.ripple || useRippleStore.getState().picked === keyOf(target.ids))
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

/**
 * Whether the bar is about a whole ripple that has all of `changed` in it, so an undo that changed only
 * some of them leaves it about everyone
 */
export function staysWholeRipple(changed: ReadonlySet<number>): boolean {
    const { on, target } = useRippleStore.getState();
    if (!on || !target?.ripple || aboutPicked(target)) return false;
    const { windows } = target.ripple;
    return changed.size > 0 && [...changed].every((id) => windows.has(id));
}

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
    dropWaiting();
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
    plan: RipplePlan,
    start: number,
): Map<number, RippleWindow> =>
    rippleWindows(leavingIn(plan), {
        start,
        gap: plan.gap ?? DEFAULT_RIPPLE.gap,
        counts: plan.counts ?? DEFAULT_RIPPLE.counts,
        atOnce: plan.atOnce,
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

/** How many leave at once in a ripple in the order `order`, made of `steps`; `false` when it isn't */
function groupedBy(
    steps: RipplePlan["steps"],
    order: ShownRipple["order"],
): RipplePlan["together"] | false {
    for (const together of [null, order[0]?.length ?? 1]) {
        const groups = groupsOf(steps, together);
        if (
            groups.length === order.length &&
            groups.every((ids, i) => keyOf(ids) === keyOf(order[i]!))
        )
            return together;
    }
    return false;
}

/** The line `steps` as a ripple in the order `order` goes along it from both ends; `null` when not so */
function fromEndsOf(
    steps: RipplePlan["steps"],
    order: ShownRipple["order"],
): Pick<RipplePlan, "steps" | "together" | "ends"> | null {
    // The first and last to leave are a group each, or one of each end
    const sizes = [order[0], order[order.length - 1]].flatMap((ids) => [
        ids?.length ?? 1,
        Math.ceil((ids?.length ?? 1) / 2),
    ]);
    for (const together of [null, ...new Set(sizes)]) {
        const ends = endsRead(groupsOf(steps, together), order);
        if (ends)
            return { steps, together: together === 1 ? null : together, ends };
    }
    return null;
}

/** Whether those of `ripple` are the ones in `steps`, and none goes before one ahead of them */
function inOrder(
    steps: RipplePlan["steps"],
    { windows, atOnce }: ShownRipple,
): boolean {
    const ids = steps.flat();
    const turns = ids.map((id) => {
        const w = windows.get(id);
        return w ? turnOf(w, atOnce) : NaN;
    });
    return (
        ids.length === windows.size &&
        turns.every((turn, i) => i === 0 || turn >= turns[i - 1]!)
    );
}

/**
 * How `ripple` was made: as the tool remembers, while the show still says so; else as it reads. Where
 * several lines go at once it says so too, however that came about, as when a side is pulled across
 * ranks with room between them.
 */
function planOf(ripple: ShownRipple): RipplePlan {
    const plan = madeAs(ripple);
    const { target } = useRippleStore.getState();
    if (
        plan.gap === null ||
        plan.lines ||
        plan.ends ||
        plan.rings ||
        plan.every
    )
        return plan;
    if (!target?.lines || plan.drawn) return plan;
    const read = linesRead(target.lines, leavingIn(plan));
    if (!read) return plan;
    return { ...plan, ...read, steps: read.lines.flat() };
}

/** `planOf`, but for lines that go at once by themselves */
function madeAs(ripple: ShownRipple): RipplePlan {
    const { plan, orders, target } = useRippleStore.getState();
    if (plan && sameWindows(windowsOf(plan, ripple.start), ripple.windows))
        return plan;
    const { gap, counts, order, atOnce } = ripple;
    // Counts apart nobody would step to were worked out from the counts in all
    const held = {
        ...(gap !== null && !steppedGap(gap)
            ? { inAll: onTick(ripple.end - ripple.start) }
            : {}),
        ...(atOnce ? { atOnce } : {}),
    };
    for (const made of orders)
        if (made.every && sameSteps(leavingIn(made), order))
            return { ...made, gap, counts, ...held };
    for (const { steps, drawn, rings, lines, eachLine } of orders) {
        if (lines) {
            const read = linesRead(
                lines.map((line) => line.flat()),
                order,
            );
            if (read && gap !== null)
                return { steps, eachLine, ...read, gap, counts, ...held };
            continue;
        }
        const made = { steps, drawn, ...(rings ? { rings } : {}) };
        const together = groupedBy(steps, order);
        if (together !== false)
            return { ...made, together, gap, counts, ...held };
        // With some given counts of their own, they may still leave in that order
        if (gap === null && inOrder(steps, ripple))
            return { ...made, together: null, gap, counts, ...held };
    }
    // One from both ends is told by the line they stand in, or an order it was made in
    if (gap !== null)
        for (const steps of [
            ...orders.map((o) => o.steps),
            ...(target?.along ? [target.along] : []),
        ]) {
            const read = fromEndsOf(steps, order);
            if (read) return { ...read, gap, counts, ...held };
        }
    // In waves is told by the line they stand in too, where it is one: files of a block one after
    // another would read as ranks that go as one
    if (gap !== null && target?.along?.every((ids) => ids.length === 1))
        for (const steps of [target.along, [...target.along].reverse()]) {
            const read = wavesRead(steps, order);
            if (read) return { steps, ...read, gap, counts, ...held };
        }
    return { steps: order, together: null, gap, counts, ...held };
}

/** How many leave at once, which pulling a side over the same ripple again keeps */
const togetherNow = (target: RippleTarget): RipplePlan["together"] =>
    target.ripple && !aboutPicked(target)
        ? planOf(target.ripple).together
        : null;

/** Whether several lines were made to go at once, which pulling a side over them again keeps */
const goesAtOnceStill = (target: RippleTarget): boolean =>
    !!target.ripple &&
    !aboutPicked(target) &&
    planOf(target.ripple).eachLine === true;

const shownPlan = (): RipplePlan | null => {
    const { target } = useRippleStore.getState();
    if (!target?.ripple || aboutPicked(target)) return null;
    return ownDraft()?.plan ?? planOf(target.ripple);
};

/** Who leaves together in the ripple `plan` tells: where the counts apart differ, as the show has it */
const groupsIn = (plan: RipplePlan): RipplePlan["steps"] =>
    plan.gap === null
        ? useRippleStore.getState().target!.ripple!.order
        : leavingIn(plan);

/** As `groupsIn`, but one end's and the other's as the two groups they are */
const groupsAt = (plan: RipplePlan): RipplePlan["steps"] =>
    plan.gap === null ? groupsIn(plan) : alongLine(plan);

/** Who leaves together in the whole ripple the bar is about; `null` when it's about some picked */
export const shownGroups = (): RipplePlan["steps"] | null => {
    const plan = shownPlan();
    return plan && groupsAt(plan);
};

/** Both parts of the line of a ripple that goes from both ends, each in the order it leaves */
export function shownParts():
    | (ReturnType<typeof partsOf> & { readonly outward: boolean })
    | null {
    const plan = shownPlan();
    if (!plan?.ends || plan.lines || !hasBothEnds(plan)) return null;
    return {
        ...partsOf(alongLine(plan), plan.ends),
        outward: plan.ends.outward === true,
    };
}

/**
 * The line through the performers in the order they go, for the ripple shown or the order suggested.
 * `null` where it would tell nothing: ranks that go as one, or an order dealt out at random. Only
 * while orders are drawn: a box and its counts tell it without.
 */
export function shownThread(): {
    readonly order: readonly number[];
    readonly suggested: boolean;
    /** Both parts of one from both ends, or several lines, each from the first to leave */
    readonly parts?: readonly (readonly number[])[];
} | null {
    const { target, way } = useRippleStore.getState();
    if (!target || way !== "order") return null;
    const suggestion = shownSuggestion();
    if (suggestion) return { order: suggestion.flat(), suggested: true };
    const plan = shownPlan();
    if (!plan) return null;
    // Who comes first inside a rank that goes as one isn't told
    const ordered =
        plan.together !== null || plan.steps.every((ids) => ids.length === 1);
    const order = plan.steps.flat();
    if (plan.lines) {
        const lines = plan.lines.map((line) => line.flat());
        return plan.lines.flat().every((ids) => ids.length === 1)
            ? { order: lines.flat(), suggested: false, parts: lines }
            : null;
    }
    if (!ordered || !(plan.drawn || runsThrough(order, target.at))) return null;
    const parts = shownParts();
    return {
        order,
        suggested: false,
        ...(parts ? { parts: [parts.first, parts.last] } : {}),
    };
}

/** The numbers of a whole ripple */
export type RippleCount = "together" | "gap" | "counts" | "inAll" | "every";

/** The counts from the first one leaving to the last one arriving, those being stepped included */
function countsInAll(): number {
    const windows = [
        ...(
            ownDraft()?.windows ??
            useRippleStore.getState().target!.ripple!.windows
        ).values(),
    ];
    return onTick(
        Math.max(...windows.map((w) => w.end)) -
            Math.min(...windows.map((w) => w.start)),
    );
}

/**
 * A whole ripple's numbers, those being stepped included; `null` ones differ. Of the counts apart
 * and the counts in all, `workedOut` is the one that follows from the other
 */
export function shownCounts():
    | (Readonly<Record<RippleCount, number | null>> & {
          readonly workedOut: "gap" | "inAll" | null;
      })
    | null {
    const plan = shownPlan();
    if (!plan) return null;
    const groups = groupsIn(plan);
    return {
        together:
            plan.gap === null ? atATime(groupsIn(plan)) : togetherIn(plan),
        gap: plan.gap,
        counts: plan.counts,
        inAll: countsInAll(),
        every: hasWaves(plan) ? plan.every! * aTurn(plan) : null,
        workedOut:
            groups.length < 2 || plan.gap === null
                ? null
                : plan.inAll === undefined
                  ? "inAll"
                  : "gap",
    };
}

/** How many go in a turn, by which those in each wave are counted: along each line, from both its ends */
const inATurn = (plan: RipplePlan, together: number): number =>
    together * (hasBothEnds(plan) ? 2 : 1);

/** `inATurn` now; 1 where turns differ, as rings do, and what a wave has is told in turns */
const aTurn = (plan: RipplePlan): number => {
    const together = togetherIn(plan);
    return together ? inATurn(plan, together) : 1;
};

/** Whether what each wave has is told in groups, as they aren't all as many */
export const wavesInGroups = (): boolean => {
    const plan = shownPlan();
    return !!plan && !togetherIn(plan);
};

/** Whether `plan` goes in several waves; one as long as the line is just the ripple */
const hasWaves = (plan: RipplePlan): boolean =>
    plan.every !== undefined &&
    plan.gap !== null &&
    plan.every < oneWave(plan).length;

/** `plan` with the numbers that differ made the usual ones */
const evened = (plan: RipplePlan): RipplePlan => ({
    ...plan,
    gap: plan.gap ?? DEFAULT_RIPPLE.gap,
    counts: plan.counts ?? DEFAULT_RIPPLE.counts,
});

/** The next `which` one more or fewer, which the ripple may not go to (`rangeOf`) */
function nextCount(plan: RipplePlan, which: RippleCount, by: 1 | -1): number {
    if (which === "gap") return nextGap(plan.gap ?? DEFAULT_RIPPLE.gap, by);
    if (which === "counts") {
        const now = plan.counts ?? DEFAULT_RIPPLE.counts;
        return by === 1 ? Math.floor(now) + 1 : Math.ceil(now) - 1;
    }
    if (which === "inAll") {
        const now = countsInAll();
        return by === 1 ? Math.floor(now) + 1 : Math.ceil(now) - 1;
    }
    if (which === "every") return (plan.every! + by) * aTurn(plan);
    // Of groups of several sizes, as many as the largest, or one fewer
    const groups = groupsAt(plan);
    const now = plan.gap === null ? atATime(groups) : togetherIn(plan);
    if (now !== null) return now + by;
    const most = Math.max(...groups.map((ids) => ids.length));
    return by === 1 ? most : most - 1;
}

/** The least and most `which` can be; `null` when it can't change */
function rangeOf(
    plan: RipplePlan,
    which: RippleCount,
): readonly [number, number] | null {
    const groups = groupsIn(plan).length;
    if (which === "together") {
        const everyone = Math.max(
            ...(plan.lines ?? [plan.steps]).map((line) => line.flat().length),
        );
        return everyone > 1 ? [1, everyone] : null;
    }
    if (which === "every")
        return hasWaves(plan)
            ? [2 * aTurn(plan), (oneWave(plan).length - 1) * aTurn(plan)]
            : null;
    // Everyone in all has to leave some time after the first, or they'd all go together
    if (which === "counts")
        return [
            1,
            plan.inAll === undefined || groups < 2
                ? MAX_RIPPLE_COUNTS
                : Math.max(1, Math.ceil(plan.inAll) - 1),
        ];
    // Everyone going together has no counts apart
    if (groups < 2) return null;
    if (which === "gap") return [0, MAX_RIPPLE_GAP];
    const { counts } = evened(plan);
    return [counts! + 1, counts! + MAX_RIPPLE_GAP * (groups - 1)];
}

/**
 * `plan` with `which` at `value`. Counts apart let the ripple run as long as that takes; counts in
 * all hold, whatever else is changed, until counts apart are set again.
 */
function withCount(
    plan: RipplePlan,
    which: RippleCount,
    value: number,
): RipplePlan {
    const { inAll, inWave, ...even } = evened(plan);
    if (which === "gap") return { ...even, inWave, gap: value };
    // Each wave has as many performers, in more turns or fewer
    const inEach =
        which === "together" && hasWaves(plan)
            ? (inWave ?? plan.every! * aTurn(plan))
            : null;
    return fitted({
        ...even,
        ...(inAll === undefined ? {} : { inAll }),
        ...(which === "every" || inWave === undefined ? {} : { inWave }),
        ...(inEach === null
            ? {}
            : {
                  every: Math.max(2, Math.round(inEach / inATurn(plan, value))),
                  inWave: inEach,
              }),
        [which]: which === "every" ? Math.round(value / aTurn(plan)) : value,
    });
}

/** Whether the ripple's `which` can go `by` one more */
export function canStepRipple(which: RippleCount, by: 1 | -1): boolean {
    const plan = shownPlan();
    const range = plan && rangeOf(plan, which);
    if (!range) return false;
    const next = nextCount(plan, which, by);
    return next >= range[0] && next <= range[1];
}

/** Whether there is an order to shuffle */
export function canShuffleRipple(): boolean {
    const plan = shownPlan();
    return !!plan && plan.gap !== 0 && groupsIn(plan).length > 1;
}

/** Runs `step` once the show is read again, so it starts from the counts just written */
const whenRead = (step: () => void): void => {
    if (ownDraft() || !useRippleStore.getState().reading) {
        step();
        return;
    }
    const press: WaitingPress = {
        on: editWindow(),
        done: rippleTargetRead().then((target) => {
            if (target && !press.dropped) step();
            if (waiting === press) waiting = null;
        }),
        before: waiting,
    };
    waiting = press;
};

/** A press that waits for the show to be read (`whenRead`) */
interface WaitingPress {
    /** The counts edited then: elsewhere, it isn't taken */
    readonly on: string;
    readonly done: Promise<void>;
    readonly before: WaitingPress | null;
    dropped?: boolean;
}

/** The last of them */
let waiting: WaitingPress | null = null;

function dropWaiting(): void {
    for (let press = waiting; press; press = press.before) press.dropped = true;
    waiting = null;
}

/**
 * Puts the tool away, keeping a count just stepped or typed. One still waiting for the show to be read
 * is taken first; asked again meanwhile, it goes at once.
 */
export function finishRipple(): void {
    const press = waiting;
    waiting = null;
    if (press?.on === editWindow()) {
        void press.done.then(finishRipple);
        return;
    }
    void writeRippleDraft();
    closeRipple();
}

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

/** Shows and writes the ripple with `which` at `value` */
function setCount(plan: RipplePlan, which: RippleCount, value: number): void {
    const next = withCount(plan, which, value);
    if (which !== "counts" || plan.gap !== null || plan.atOnce) {
        draftPlan(next);
        return;
    }
    const now =
        ownDraft()?.windows ??
        useRippleStore.getState().target!.ripple!.windows;
    draftWindows(
        new Map(
            [...now].map(([id, { start }]) => [
                id,
                { start, end: onTick(start + value) },
            ]),
        ),
        { ...next, gap: null },
    );
}

/**
 * One more or fewer at a time, counts apart, counts each, or counts in all. How many at a time, how
 * far apart and how long in all even out counts set by hand; counts each leaves who leaves when as
 * it is, unless the counts in all hold.
 */
export const stepRipple = (which: RippleCount, by: 1 | -1): void =>
    whenRead(() => {
        if (!canStepRipple(which, by)) return;
        const plan = shownPlan()!;
        setCount(plan, which, nextCount(plan, which, by));
    });

/** The number typed for `which`, brought to one it can be; halves only for counts apart */
export const typeRipple = (which: RippleCount, typed: number): void =>
    whenRead(() => {
        const plan = shownPlan();
        const range = plan && rangeOf(plan, which);
        if (!range || !Number.isFinite(typed)) return;
        const near =
            which === "gap" ? Math.round(typed * 2) / 2 : Math.round(typed);
        setCount(plan, which, Math.min(range[1], Math.max(range[0], near)));
    });

/** The last to leave goes first, with the counts apart as they were */
export const reverseRipple = (): void =>
    whenRead(() => {
        const plan = shownPlan();
        const { target } = useRippleStore.getState();
        if (!plan || !canReverseRipple()) return;
        // From both ends, it turns to go from where they meet. Of one cut up again from the other
        // end, twos of an odd number would change partners
        const next = hasBothEnds(plan)
            ? {
                  ...plan,
                  ends: {
                      meet: plan.ends!.meet,
                      outward: !plan.ends!.outward,
                  },
              }
            : plan.lines && plan.gap !== null
              ? { ...plan, lines: plan.lines.map(turnedLine) }
              : plan.steps.every((ids) => ids.length === 1) && divides(plan)
                ? { ...plan, steps: [...plan.steps].reverse() }
                : {
                      ...plan,
                      steps: [...groupsAt(plan)]
                          .reverse()
                          .map((ids) => [...ids].reverse()),
                      together: null,
                  };
        // Even counts are worked out again, so a turned ripple's are to the tick what it would be made with
        if (plan.gap !== null && plan.counts !== null) draftPlan(next);
        else
            draftWindows(
                reversedWindows(
                    ownDraft()?.windows ?? target!.ripple!.windows,
                    plan.atOnce,
                ),
                next,
            );
    });

const turnedLine = (line: RipplePlan["steps"]): RipplePlan["steps"] =>
    [...line].reverse();

/** The lines that go at once in the ripple shown, each in the order it leaves; `null` for one line */
export function shownLines(): readonly RipplePlan["steps"][] | null {
    const plan = shownPlan();
    if (!plan?.lines || plan.gap === null) return null;
    return alongLines(plan).map((line) => fromBothEnds(line, plan.ends));
}

/** Whether they stand in separate lines, which can go at once or one after another */
export const hasLines = (): boolean => {
    const { target } = useRippleStore.getState();
    return !!shownPlan() && !!target?.lines;
};

/** Whether the lines of the ripple shown can go at once: some time has to be between them */
export const canGoEachLine = (): boolean =>
    hasLines() && shownPlan()!.gap !== 0;

/** Every line ripples at once, each along itself; or one line after another again */
export const toggleEachLine = (): void =>
    whenRead(() => {
        if (!canGoEachLine()) return;
        const plan = evened(shownPlan()!);
        const lines = useRippleStore.getState().target!.lines!;
        if (!plan.lines) {
            const { rings: _, ...even } = plan;
            draftPlan(fitted(withLines(even, lines)));
            return;
        }
        const { lines: own, eachLine: _, ...one } = plan;
        // Pulled across so that they went at once by themselves, they'd still do
        const still = linesRead(lines, oneWave(one)) !== null;
        draftPlan(fitted(still ? { ...one, steps: own!.flat() } : one));
    });

/** Whether one line of those going at once can be turned round: from both ends it's the same */
export const canTurnLine = (): boolean => {
    const plan = shownPlan();
    return !!plan?.lines && plan.gap !== null && plan.gap !== 0 && !plan.ends;
};

/** Line `index` of those going at once goes from its other end; the others stay */
export const turnLine = (index: number): void =>
    whenRead(() => {
        if (!canTurnLine()) return;
        const plan = shownPlan()!;
        draftPlan({
            ...plan,
            eachLine: true,
            lines: plan.lines!.map((line, i) =>
                i === index ? turnedLine(line) : line,
            ),
        });
    });

/**
 * Whether the line `plan` tells runs through them, from one neighbor to the next, so it has two ends.
 * One dealt out at random doesn't.
 */
function hasEnds(plan: RipplePlan, target: RippleTarget): boolean {
    if (plan.drawn !== undefined) return plan.drawn;
    const middles = middlesOf(alongLine(plan), target.at);
    return runsThrough([...middles.keys()], new Map(middles.entries()));
}

/** `plan` along the line they stand in, where its own order has no ends */
function withEnds(plan: RipplePlan, target: RippleTarget): RipplePlan {
    if (plan.lines || !target.along || hasEnds(plan, target)) return plan;
    const together = atATime(groupsAt(plan));
    return {
        ...plan,
        steps: target.along,
        together: atATime(target.along) === together ? null : together,
    };
}

/** Whether the ripple shown goes from both ends of its line, in or out */
export const goesFromBothEnds = (): boolean => {
    const plan = shownPlan();
    return !!plan && hasBothEnds(plan);
};

/** Whether the ripple shown is of enough groups to go from both ends, with some time between them */
export function canGoFromBothEnds(): boolean {
    const plan = shownPlan();
    if (!plan || plan.gap === 0 || plan.rings) return false;
    const { target } = useRippleStore.getState();
    return alongLines(withEnds(plan, target!)).some(
        (groups) => groups.length >= LEAST_GROUPS,
    );
}

/** The ripple goes from both ends at once, to meet in the middle; or from one end again */
export const toggleBothEnds = (): void =>
    whenRead(() => {
        if (!canGoFromBothEnds()) return;
        const { ends, inWave: _, ...plan } = evened(shownPlan()!);
        const { target } = useRippleStore.getState();
        draftPlan(
            fitted(
                ends
                    ? plan
                    : { ...withEnds(plan, target!), ends: { meet: 0.5 } },
            ),
        );
    });

/** Whether the ripple shown goes in several waves, one after the other down the line */
export const goesInWaves = (): boolean => {
    const plan = shownPlan();
    return !!plan && hasWaves(plan);
};

/** Whether the ripple shown is of enough turns for two waves, with some time between them */
export const canGoInWaves = (): boolean => {
    const plan = shownPlan();
    return (
        !!plan &&
        plan.gap !== 0 &&
        (plan.gap === null ? groupsIn(plan) : oneWave(plan)).length >=
            LEAST_TURNS
    );
};

/** Two waves go through them, the second setting off as the first is halfway; or one again */
export const toggleWaves = (): void =>
    whenRead(() => {
        if (!canGoInWaves()) return;
        const plan = shownPlan()!;
        const { every: _, inWave: __, ...one } = evened(plan);
        draftPlan(
            fitted(
                hasWaves(plan)
                    ? one
                    : { ...one, every: Math.ceil(oneWave(one).length / 2) },
            ),
        );
    });

/** The page after the one the tool is on, which the ripple shown can be repeated on */
const pageAfter = (): PageBox | null => {
    const { target } = useRippleStore.getState();
    const { pageBoxes } = useTimelineSelectionStore.getState();
    return (
        (target && pageBoxes.find((b) => b.start === target.box.end)) ?? null
    );
};

/** Whether there is a whole ripple shown, and a page after it to repeat it on */
export const canRepeatRipple = (): boolean =>
    shownPlan() !== null && pageAfter() !== null;

/**
 * Ripples the next page as this one: everyone who moves there leaves as many counts into it as they do
 * here, so it may set off before this page's is done. The tool goes along to it.
 */
export async function repeatRipple(select: Select): Promise<void> {
    const target = await targetNow();
    const page = pageAfter();
    if (!target?.ripple || !page || !canRepeatRipple()) return;
    const candidates = await readRippleCandidates(db, page);
    const later = firstCount(page) - firstCount(target.box);
    const windows = new Map(
        [...target.ripple.windows].flatMap(([id, { start, end }]) =>
            candidates.get(id)?.blocked === null
                ? [[id, { start: start + later, end: end + later }] as const]
                : [],
        ),
    );
    if (windows.size === 0) {
        toast.info(tolgee.t("ripple.nobodyNext"));
        return;
    }
    stopRipplePlayback();
    await playbackEnded();
    // As going to the page does, a loop goes along
    const goTo = ({ start, end }: PageBox) => {
        const state = useTimelineSelectionStore.getState();
        state.selectRange(start, end);
        if (state.loop && !state.isolation) state.setLoop({ start, end });
    };
    goTo(page);
    await rippleTargetRead();
    if ((await ripplePerformers({ box: page, windows })) !== null)
        select([...windows.keys()]);
    // Refused, and said why: back to the ripple there is
    else goTo(target.box);
}

/** What everyone in the ripple shown does together; `null` when they leave and arrive in turn */
export const shownAtOnce = (): AtOnce | null => shownPlan()?.atOnce ?? null;

/** Whether the ripple shown can have everyone leave, or arrive, together: they go one after another */
export const canGoAtOnce = (): boolean => {
    const plan = shownPlan();
    return !!plan && plan.gap !== 0 && groupsIn(plan).length > 1;
};

/** Everyone leaves, or arrives, together, in as many counts in all as now; or in turn again */
export const toggleAtOnce = (which: AtOnce): void =>
    whenRead(() => {
        if (!canGoAtOnce()) return;
        const { atOnce, ...plan } = evened(shownPlan()!);
        draftPlan(atOnce === which ? plan : { ...plan, atOnce: which });
    });

/** Where both ends of the ripple shown meet, among everywhere they can; `null` from one end */
export function shownMeeting(): {
    readonly spots: readonly MeetingSpot[];
    readonly now: number;
    readonly outward: boolean;
} | null {
    const plan = shownPlan();
    const { target } = useRippleStore.getState();
    // Several lines each meet in their own middle
    if (!plan?.ends || plan.lines) return null;
    const groups = alongLine(plan);
    const spots = meetingSpots(groups, target!.at);
    if (spots.length === 0) return null;
    const wait = waitOf(plan.ends, groups.length);
    return {
        spots,
        now: spots.findIndex((spot) => spot.wait === wait),
        outward: plan.ends.outward === true,
    };
}

/** `plan` with its ends meeting where the last waits `wait` groups for the first */
const meetingAt = (plan: RipplePlan, wait: number): RipplePlan =>
    fitted({
        ...plan,
        ends: { ...plan.ends, meet: meetFor(wait, alongLine(plan).length) },
    });

/** The ends meet at `spot`: shown as it's dragged, and written once let go (`writeRippleDraft`) */
export function dragMeeting({ wait }: MeetingSpot): void {
    const plan = shownPlan();
    if (!plan?.ends || shownMeeting()?.spots.every((s) => s.wait !== wait))
        return;
    draftPlan(meetingAt(plan, wait));
    if (writing) clearTimeout(writing);
    writing = null;
}

/** The ends meet at `spot`, written once the presses stop */
export const moveMeeting = ({ wait }: MeetingSpot): void =>
    whenRead(() => {
        const plan = shownPlan();
        if (plan?.ends) draftPlan(meetingAt(plan, wait));
    });

/** Whether `plan` cut into groups leaves nobody over */
const divides = ({ steps, together }: RipplePlan): boolean =>
    together === null || steps.flat().length % together === 0;

/** Whether the ripple shown has an order to turn round */
export const canReverseRipple = (): boolean => {
    const plan = shownPlan();
    return !!plan && plan.gap !== 0 && groupsIn(plan).length > 1;
};

/** Deals who leaves when out at random, as many at a time and as far apart as before */
export const shuffleRipple = (random: () => number = Math.random): void =>
    whenRead(() => {
        if (!canShuffleRipple()) return;
        const { ends, lines, every, eachLine: _, ...shown } = shownPlan()!;
        // Dealt out, they go from no end: those of both ends who left together still do, others now
        const plan: RipplePlan =
            ends || lines || every
                ? {
                      ...shown,
                      steps: leavingIn({ ...shown, ends, lines, every }),
                      together: null,
                  }
                : shown;
        const now = windowsOf(plan, 0);
        let next = plan;
        // As it was isn't shuffled. Only a few performers come out so, and not often
        for (let i = 0; i < 20 && sameWindows(windowsOf(next, 0), now); i++)
            next = {
                ...plan,
                steps: shuffleSteps(plan.steps, random),
                drawn: false,
                rings: undefined,
            };
        draftPlan(evened(next));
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
            ? by === 1
                ? Math.floor(same) + 1
                : Math.ceil(same) - 1
            : which === "leave"
              ? Math.min(...all)
              : Math.max(...all);
    const next = picked.map(([id, w]): readonly [number, RippleWindow] => [
        id,
        which === "arrive"
            ? { start: w.start, end: to }
            : {
                  start: to,
                  end: withPage ? flag : onTick(to + w.end - w.start),
              },
    ]);
    const fits = next.every(
        ([, { start, end }]) =>
            start >= SHOW_START_BEAT && onTick(end - start) >= 1,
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

/** `target` once the ripple it's about, `timelineId` now, has these counts */
function withWindows(
    target: RippleTarget,
    windows: ReadonlyMap<number, RippleWindow>,
    timelineId: number,
): RippleTarget {
    const read = readRipple(
        [...windows].map(([marcherId, w]) => ({ marcherId, ...w })),
    );
    const now = (ripple: ShownRipple | null) =>
        ripple && read && { ...read, timelineId };
    return {
        ...target,
        ripple: now(target.ripple),
        join: now(target.join),
        windows: new Map([
            ...target.windows,
            ...[...windows].map(
                ([id, w]) => [id, { ...w, rippled: true }] as const,
            ),
        ]),
    };
}

async function landDraft(draft: RippleDraft): Promise<void> {
    const { windows, plan, box } = draft;
    const result = await ripplePerformers({ box, windows });
    if (result && plan) setRipplePlan(plan);
    // Unless another press came since. What was written stands in till the tool has read it, so the
    // bar doesn't go back to the counts before for a moment
    if (useRippleStore.getState().draft === draft)
        useRippleStore.setState(({ target }) => ({
            draft: null,
            ...(result && target && draftOf(draft, target)
                ? { target: withWindows(target, windows, result.timelineId) }
                : {}),
        }));
    if (useRippleStore.getState().writing === draft) setRippleWriting(null);
}
