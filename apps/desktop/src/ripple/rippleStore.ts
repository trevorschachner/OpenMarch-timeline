/**
 * The Ripple tool (docs/timeline/ui.md UI-29) while it's on, outside React: the page it's about,
 * who can ripple there, the ripple they're in now, the box over them, and the drag being drawn.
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
    boxRound,
    inBox,
    type Box,
    type BoxSide,
    type BoxSweep,
} from "./rippleBox";
import type { XY } from "./rippleLoop";

/** A stored ripple, as the tool shows it */
export interface ShownRipple extends ReadRipple {
    readonly timelineId: number;
}

export interface RippleTarget {
    /** The page they ripple on */
    readonly box: PageBox;
    /** Where everyone who can ripple there is drawn: where they leave from, at the page's flag */
    readonly at: ReadonlyMap<number, XY>;
    /** Where each of them arrives */
    readonly to: ReadonlyMap<number, XY>;
    /** The selected performers who can; none selected: whoever a box is drawn over */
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
    /** Who the marker reached together, in order, each step on from the one before */
    readonly steps: readonly (readonly number[])[];
    /** How many leave at once (`groupsOf`); `null` for whoever the marker reaches together */
    readonly together: number | null;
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

/** A box drawn over performers, with who was in it and where */
export interface DrawnBox {
    readonly box: Box;
    readonly at: ReadonlyMap<number, XY>;
    /** The counts edited when it was drawn (`editWindow`) */
    readonly on: string;
}

/** A side of the box being pulled across */
export interface RipplePull {
    readonly kind: "pull";
    readonly box: Box;
    readonly side: BoxSide;
    readonly sweep: BoxSweep;
    readonly at: ReadonlyMap<number, XY>;
    /** How far across it is, in field units */
    readonly across: number;
    /** Who it has hit, and when, in ms */
    readonly hits: ReadonlyMap<number, number>;
    /** When it was taken hold of, and last moved, in ms */
    readonly began: number;
    readonly moved: number;
    /** They leave by the pace of the hand (My hand) */
    readonly hand: boolean;
    /** How long a count lasts here, in ms */
    readonly countMs: number;
}

/** What is being drawn on the field, in field units */
export type RippleDrag =
    | { readonly kind: "box"; readonly box: Box }
    | { readonly kind: "loop"; readonly points: readonly XY[] }
    | RipplePull;

/** The side last pulled across, which sweeps again as the ripple plays */
export interface Swept {
    readonly box: Box;
    readonly side: BoxSide;
    readonly on: string;
    /** They left by the pace of the hand */
    readonly hand: boolean;
}

interface RippleState {
    readonly on: boolean;
    /** `null` while it's off or first read, and on a page with nothing to ripple */
    readonly target: RippleTarget | null;
    /** The show is being read, so `target` may be out of date */
    readonly reading: boolean;
    readonly drag: RippleDrag | null;
    /** The box as it was last drawn; without one it goes round whoever the tool is about */
    readonly drawn: DrawnBox | null;
    readonly swept: Swept | null;
    /** The side of the box the pointer is on */
    readonly hover: BoxSide | null;
    /** The next side pulled sends them off by the pace of the hand, not evenly */
    readonly hand: boolean;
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
    drag: null,
    drawn: null,
    swept: null,
    hover: null,
    hand: false,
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

/** The counts being edited, as a key: what a drag is drawn on */
export const editWindow = (): string => {
    const { selection } = useTimelineSelectionStore.getState();
    return selection.kind === "range"
        ? `${selection.start}:${selection.end}`
        : selection.kind;
};

/**
 * What the tool is about once it's read, which a quick drag can end before; `null` where there's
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

type Shown = "drag" | "drawn" | "swept" | "hover" | "hand";

/** What the tool shows on the field, which the show knows nothing of */
export const showRipple = (now: Partial<Pick<RippleState, Shown>>): void =>
    useRippleStore.setState((s) => (s.on ? now : s));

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

/** Those of the ripple the tool can change */
export const membersOf = (
    ripple: ShownRipple,
    target: RippleTarget,
): number[] => [...ripple.windows.keys()].filter((id) => target.at.has(id));

/** How far a box stands clear of the performers it goes round: in steps, and on screen in pixels */
const PAD_STEPS = 1.5;
const PAD_PX = 26;

/** The box over the performers the tool is about, and where they stand */
export interface ShownBox {
    readonly box: Box;
    readonly at: ReadonlyMap<number, XY>;
}

/**
 * The box to pull a side of: as it was drawn while it still holds just the performers the tool is
 * about, else round them. None round one alone, nor over some picked from their ripple, whose own
 * counts the bar is about. `step` is a step in field units, and `zoom` screen pixels to one.
 */
export function shownBox(
    { target, drawn, picked }: Pick<RippleState, "target" | "drawn" | "picked">,
    step: number,
    zoom: number,
): ShownBox | null {
    const own = drawn && drawn.on === editWindow() ? drawn : null;
    // Just drawn: those in it are being selected
    if (!target) return picked === null ? own : null;
    const { ids, ripple } = target;
    if (ripple && picked !== null && picked === keyOf(ids)) return null;
    const about =
        ids.length > 0 ? ids : ripple ? membersOf(ripple, target) : [];
    const at = new Map(
        about.flatMap((id) => {
            const p = target.at.get(id);
            return p ? [[id, p] as const] : [];
        }),
    );
    if (
        own &&
        keyOf([...own.at.keys()]) === keyOf(about) &&
        [...at.values()].every((p) => inBox(own.box, p))
    )
        return { box: own.box, at };
    if (at.size < 2) return null;
    const box = boxRound(
        [...at.values()],
        Math.max(step * PAD_STEPS, PAD_PX / Math.max(zoom, 1e-9)),
    );
    return box && { box, at };
}
