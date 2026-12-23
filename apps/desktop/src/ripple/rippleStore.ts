/**
 * The Ripple tool (docs/timeline/ui.md UI-29) while it's on, outside React: the page it's about,
 * who can ripple there, the ripple they're in now, and the swipe being drawn.
 *
 * What the tool shows is read from the show (`readRippleTarget`) and read again after every edit,
 * undo, redo, and change of page or selection, so it never holds an order or counts of its own. The
 * one exception is a count being stepped (`draft`), shown at once and written a moment later, so
 * going from 4 counts to 8 is one edit.
 */
import { create } from "zustand";
import type { ReadRipple } from "@/timeline/moveRipple";
import type { PageBox } from "@/stores/TimelineSelectionStore";
import {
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
}

/** The counts of a ripple being stepped, not written yet */
export interface RippleDraft {
    readonly gap: number;
    readonly counts: number;
}

interface RippleState {
    readonly on: boolean;
    /** `null` while it's off, or being read */
    readonly target: RippleTarget | null;
    /** The swipe being drawn, in field units */
    readonly swipe: readonly XY[] | null;
    readonly draft: RippleDraft | null;
}

const OFF: RippleState = { on: false, target: null, swipe: null, draft: null };

export const useRippleStore = create<RippleState>(() => OFF);

export const openRipple = (): void =>
    useRippleStore.setState({ ...OFF, on: true });

/** Puts the tool away. True when it was on */
export function closeRipple(): boolean {
    if (!useRippleStore.getState().on) return false;
    useRippleStore.setState(OFF);
    return true;
}

export const setRippleTarget = (target: RippleTarget | null): void =>
    useRippleStore.setState((s) => (s.on ? { target } : s));

/**
 * What the tool is about once it's read, which a quick swipe can end before; `null` once the tool
 * is put away.
 */
export const rippleTargetRead = (): Promise<RippleTarget | null> =>
    new Promise((resolve) => {
        const settled = ({ on, target }: RippleState): boolean => {
            if (on && !target) return false;
            resolve(target);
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
