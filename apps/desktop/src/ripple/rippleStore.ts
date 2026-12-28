/**
 * The Ripple tool (docs/timeline/ui.md UI-29) while it's on, outside React: the page it's about,
 * who can ripple there, the ripple they're in now, and the swipe being drawn.
 *
 * What the tool shows is read from the show (`readRippleTarget`) and read again after every edit,
 * undo, redo, and change of page or selection, so it never holds an order or counts of its own. The
 * exceptions: a count being stepped (`draft`), shown at once and written a moment later, so going
 * from 4 counts to 8 is one edit; and who leaves next to whom inside a group (`plan`), which counts
 * alone can't tell, so by twos can go back to one by one while the tool is on.
 */
import { create } from "zustand";
import type { ReadRipple, RippleWindow } from "@/timeline/moveRipple";
import {
    useTimelineSelectionStore,
    type PageBox,
} from "@/stores/TimelineSelectionStore";
import {
    circledBy,
    straightened,
    swipedOver,
    swipeLength,
    swipeSteps,
    type SwipeStep,
    type XY,
} from "./rippleSwipe";

/** A stored ripple, as the tool shows it */
export interface ShownRipple extends ReadRipple {
    readonly timelineId: number;
}

export interface RippleTarget {
    /** The page they ripple on */
    readonly box: PageBox;
    /** Where everyone who can ripple there is drawn now */
    readonly at: ReadonlyMap<number, XY>;
    /** The selected performers who can; none selected: whoever the swipe passes */
    readonly ids: readonly number[];
    /** Everyone selected stands still, follows the leader or is locked, so there's nobody to send */
    readonly noneCan: boolean;
    /** The ripple they're in, or the page's only one with nobody selected */
    readonly ripple: ShownRipple | null;
    /** The page's only ripple, which those selected join if they're in none */
    readonly join: ShownRipple | null;
    /** The counts everyone who moves on the page moves over, and whether in a ripple */
    readonly windows: ReadonlyMap<
        number,
        RippleWindow & { readonly rippled: boolean }
    >;
}

/** How a ripple was made, while its counts still say the same (`rippleCommands` `planOf`) */
export interface RipplePlan {
    /** Who leaves with whom, in order, one at a time (or a rank, as it was swiped) */
    readonly steps: readonly (readonly number[])[];
    /** How many of `steps` leave at once */
    readonly together: number;
    /** `null` where they differ, as when set by hand */
    readonly gap: number | null;
    readonly counts: number | null;
}

/** Counts being stepped, not written yet */
export interface RippleDraft {
    /** Everyone's counts in the ripple they'll be in */
    readonly windows: ReadonlyMap<number, RippleWindow>;
    readonly plan: RipplePlan | null;
    readonly box: PageBox;
    /** What they are for (`aboutOf`), which the tool may have moved on from when they're written */
    readonly about: string;
}

interface RippleState {
    readonly on: boolean;
    /** `null` while it's off or first read, and on a page with nothing to ripple */
    readonly target: RippleTarget | null;
    /** The show is being read, so `target` may be out of date */
    readonly reading: boolean;
    /** The swipe being drawn, in field units */
    readonly swipe: readonly XY[] | null;
    readonly draft: RippleDraft | null;
    /** The draft being written: too late to drop, so undo waits for it and undoes it */
    readonly writing: RippleDraft | null;
    readonly plan: RipplePlan | null;
    /** The last few orders ripples were made in, the latest first, to find again after an undo */
    readonly orders: readonly RipplePlan["steps"][];
    /** Who was last circled or tapped, by `keyOf`: their own counts are what the bar changes */
    readonly picked: string | null;
}

const OFF: RippleState = {
    on: false,
    target: null,
    reading: false,
    swipe: null,
    draft: null,
    writing: null,
    plan: null,
    orders: [],
    picked: null,
};

export const keyOf = (ids: readonly number[]): string =>
    [...ids].sort((a, b) => a - b).join(",");

export const useRippleStore = create<RippleState>(() => OFF);

export const openRipple = (): void =>
    useRippleStore.setState({ ...OFF, on: true, reading: true });

/** Puts the tool away. True when it was on */
export function closeRipple(): boolean {
    if (!useRippleStore.getState().on) return false;
    useRippleStore.setState(OFF);
    return true;
}

export const setRippleTarget = (target: RippleTarget | null): void =>
    useRippleStore.setState((s) => (s.on ? { target, reading: false } : s));

/** The show changed under the tool; with `moved`, what it's about did too, so `target` goes */
export const readingRipple = (moved: boolean): void =>
    useRippleStore.setState((s) =>
        s.on ? { reading: true, ...(moved ? { target: null } : {}) } : s,
    );

/** The counts being edited, as a key: what a swipe is drawn on */
export const editWindow = (): string => {
    const { selection } = useTimelineSelectionStore.getState();
    return selection.kind === "range"
        ? `${selection.start}:${selection.end}`
        : selection.kind;
};

/**
 * What the tool is about once it's read, which a quick swipe can end before; `null` where there's
 * nothing to ripple, and once the tool is put away or goes to another page.
 */
export const rippleTargetRead = (): Promise<RippleTarget | null> =>
    new Promise((resolve) => {
        const drawnOn = editWindow();
        const settled = ({ on, target, reading }: RippleState): boolean => {
            const here = on && editWindow() === drawnOn;
            if (here && reading) return false;
            resolve(here ? target : null);
            return true;
        };
        if (settled(useRippleStore.getState())) return;
        const stop = useRippleStore.subscribe((s) => {
            if (settled(s)) stop();
        });
    });

export const setRippleSwipe = (swipe: readonly XY[] | null): void =>
    useRippleStore.setState((s) => (s.on ? { swipe } : s));

export const setRippleDraft = (draft: RippleDraft | null): void =>
    useRippleStore.setState((s) => (s.on ? { draft } : s));

const KEPT_ORDERS = 10;

export const setRipplePlan = (plan: RipplePlan): void =>
    useRippleStore.setState((s) =>
        s.on
            ? {
                  plan,
                  orders: [
                      plan.steps,
                      ...s.orders.filter((o) => o !== plan.steps),
                  ].slice(0, KEPT_ORDERS),
              }
            : s,
    );

export const setRippleWriting = (writing: RippleDraft | null): void =>
    useRippleStore.setState({ writing });

export const setRipplePicked = (ids: readonly number[] | null): void =>
    useRippleStore.setState((s) =>
        s.on ? { picked: ids && ids.length > 0 ? keyOf(ids) : null } : s,
    );

/** How far a swipe may stray, and how near it must pass, in steps */
const WOBBLE_STEPS = 1;
const LEVEL_STEPS = 0.5;
/** A press that goes less than this isn't a swipe */
const MIN_SWIPE_STEPS = 1;

/** Who a swipe sends off, in order, and who it has reached so far */
export interface SwipeRead {
    readonly steps: readonly SwipeStep[];
    /** How many of `steps` the swipe has passed */
    readonly passed: number;
}

/**
 * Reads a swipe over `target`: `null` until it has gone far enough to have a direction, or while
 * there is nobody to send. `step` is a step in field units, and `reach` how near it must pass
 * someone to take them when nobody is selected.
 */
export function readSwipe(
    target: RippleTarget,
    swipe: readonly XY[],
    step: number,
    reach: number,
): SwipeRead | null {
    if (target.noneCan) return null;
    const line = straightened(swipe, step * WOBBLE_STEPS);
    const length = swipeLength(line);
    if (length < step * MIN_SWIPE_STEPS) return null;
    const at =
        target.ids.length > 0
            ? new Map(
                  target.ids.flatMap((id) => {
                      const p = target.at.get(id);
                      return p ? [[id, p] as const] : [];
                  }),
              )
            : swipedOver(swipe, target.at, reach);
    const steps = swipeSteps(line, at, step * LEVEL_STEPS);
    if (steps.length === 0) return null;
    return { steps, passed: steps.filter((s) => s.along <= length).length };
}

/** Who a drag over `target` circles, or `null` for a swipe (`circledBy`) */
export const readCircle = (
    target: RippleTarget,
    points: readonly XY[],
    step: number,
    reach: number,
): number[] | null =>
    swipeLength(points) < step * MIN_SWIPE_STEPS
        ? null
        : circledBy(points, target.at, reach, target.ids);
