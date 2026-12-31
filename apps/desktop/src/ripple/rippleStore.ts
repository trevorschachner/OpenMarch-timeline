/**
 * The Ripple tool (docs/timeline/ui.md UI-29) while it's on, outside React: the page it's about,
 * who can ripple there, the ripple they're in now, the box or shape over them, and the drag being drawn.
 *
 * What the tool shows is read from the show (`readRippleTarget`) and read again after every edit,
 * undo, redo, and change of page or selection, so it never holds an order or counts of its own. The
 * exceptions: a count being stepped (`draft`), shown at once and written a moment later, so going
 * from 4 counts to 8 is one edit; and who leaves next to whom inside a group (`plan`), which counts
 * alone can't tell, so by twos can go back to one by one while the tool is on.
 */
import { create } from "zustand";
import type { AtOnce, ReadRipple, RippleWindow } from "@/timeline/moveRipple";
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
import type { OrderSweep } from "@/pathways/marcherOrderStore";
import { nearestTo, type XY } from "./rippleLoop";
import type { BothEnds } from "./bothEnds";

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
    /** Nobody can go, some of them since their move is longer than the page (`RippleCandidate`) */
    readonly longer?: boolean;
    /** The ripple they're in, or the page's only one with nobody selected */
    readonly ripple: ShownRipple | null;
    /** The page's only ripple, which those selected join if they're in none */
    readonly join: ShownRipple | null;
    /**
     * Who would go when, for the performers selected and in no ripple yet: the order they have (Set
     * order, a placed line, a trail), or a guess from where they stand
     */
    readonly suggested: readonly (readonly number[])[] | null;
    /** The order the ripple's performers would be suggested, by which one from both ends is known */
    readonly along: readonly (readonly number[])[] | null;
    /** The separate lines the ripple's performers stand in (`linesOf`); `null` in one */
    readonly lines?: readonly (readonly number[])[] | null;
    /** The counts everyone who moves on the page moves over, and whether in a ripple */
    readonly windows: ReadonlyMap<
        number,
        RippleWindow & { readonly rippled: boolean }
    >;
}

/** How a ripple was made, while its counts still say the same (`rippleCommands` `planOf`) */
export interface RipplePlan {
    /** Who goes together, in order, each step on from the one before */
    readonly steps: readonly (readonly number[])[];
    /** How many leave at once (`groupsOf`); `null` for whoever the marker reaches together */
    readonly together: number | null;
    /** `null` where they differ, as when set by hand */
    readonly gap: number | null;
    readonly counts: number | null;
    /**
     * Everyone has arrived this many counts after the first one leaves, however many there are:
     * `gap` is worked out from it. Without it `gap` holds, and the ripple takes the counts it needs
     */
    readonly inAll?: number;
    /** `steps` are the line from one end to the other, and it goes from both */
    readonly ends?: BothEnds;
    /** What everyone does together, the other one after another: `counts` are then the fewest anyone moves */
    readonly atOnce?: AtOnce;
    /** It goes in rings out from a point, so there's no line with two ends */
    readonly rings?: boolean;
    /**
     * Separate lines that go at once, each with its own steps from its first to its last; `together`
     * and `ends` are then each line's. `steps` are how they'd go one after another
     */
    readonly lines?: readonly (readonly (readonly number[])[])[];
    /** They were made to go at once, so they still do when a side is pulled over them again */
    readonly eachLine?: boolean;
    /** A new wave sets off every this many turns, before the one ahead is through (`inWaves`) */
    readonly every?: number;
    /** How many performers each wave is meant to have, so other numbers at a time come back to it */
    readonly inWave?: number;
    /** The order was drawn through them, or taken as suggested */
    readonly drawn?: boolean;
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

/** A box or shape drawn over performers, with who was in it and where */
export interface DrawnBox extends ShownBox {
    /** The counts edited when it was drawn (`editWindow`) */
    readonly on: string;
}

/** A side of the box being pulled across */
export interface RipplePull {
    readonly kind: "pull";
    readonly shape: ShownBox;
    readonly side: BoxSide;
    readonly sweep: BoxSweep;
    /** How far across it is, in field units */
    readonly across: number;
    /** Who it has hit, and when, in ms */
    readonly hits: ReadonlyMap<number, number>;
    /** How long a count lasts here, in ms */
    readonly countMs: number;
}

/** What is being drawn on the field, in field units */
export type RippleDrag =
    | { readonly kind: "box"; readonly box: Box }
    | { readonly kind: "loop"; readonly points: readonly XY[] }
    | { readonly kind: "turn"; readonly shape: ShownBox }
    | RipplePull;

/** The side last pulled across, which sweeps again as the ripple plays */
export interface Swept {
    readonly shape: ShownBox;
    readonly side: BoxSide;
    readonly on: string;
}

/**
 * How a ripple is drawn, picked like a kind of shape: a box a side of which is pulled across, a shape
 * drawn by hand pulled across the same way, a point it goes out from in rings, or the order, from
 * performer to performer
 */
export const RIPPLE_WAYS = ["box", "shape", "point", "order"] as const;
export type RippleWay = (typeof RIPPLE_WAYS)[number];

interface RippleState {
    readonly on: boolean;
    /** What a drag draws; kept for the next time the tool is opened */
    readonly way: RippleWay;
    /** `null` while it's off or first read, and on a page with nothing to ripple */
    readonly target: RippleTarget | null;
    /** The show is being read, so `target` may be out of date */
    readonly reading: boolean;
    readonly drag: RippleDrag | null;
    /** Set order's sweep, while orders are drawn */
    readonly sweep: OrderSweep | null;
    /** The box as it was last drawn; without one it goes round whoever the tool is about */
    readonly drawn: DrawnBox | null;
    readonly swept: Swept | null;
    /** The side of the box the pointer is on, or its knob */
    readonly hover: BoxSide | "knob" | null;
    readonly draft: RippleDraft | null;
    /** The draft being written: too late to drop, so undo waits for it and undoes it */
    readonly writing: RippleDraft | null;
    readonly plan: RipplePlan | null;
    /** The last few orders ripples were made in, the latest first, to find again after an undo */
    readonly orders: readonly Pick<
        RipplePlan,
        | "steps"
        | "together"
        | "ends"
        | "drawn"
        | "rings"
        | "lines"
        | "eachLine"
        | "every"
        | "inWave"
    >[];
    /** The place both ends meet is being dragged */
    readonly meeting: boolean;
    /** Who was last circled or tapped, by `keyOf`: their own counts are what the bar changes */
    readonly picked: string | null;
}

const OFF: Omit<RippleState, "way"> = {
    on: false,
    target: null,
    reading: false,
    drag: null,
    sweep: null,
    drawn: null,
    swept: null,
    hover: null,
    draft: null,
    writing: null,
    plan: null,
    orders: [],
    meeting: false,
    picked: null,
};

export const keyOf = (ids: readonly number[]): string =>
    [...ids].sort((a, b) => a - b).join(",");

export const useRippleStore = create<RippleState>(() => ({
    ...OFF,
    way: "box",
}));

export const openRipple = (): void =>
    useRippleStore.setState({ ...OFF, on: true, reading: true });

/** Puts the tool away. True when it was on */
export function closeRipple(): boolean {
    if (!useRippleStore.getState().on) return false;
    useRippleStore.setState(OFF);
    return true;
}

/** Someone is picked in an order being drawn, and it isn't kept yet */
export const rippleSweepBegun = (): boolean =>
    (useRippleStore.getState().sweep?.picked.length ?? 0) > 0;

/** Picks how the next drag draws */
export const setRippleWay = (way: RippleWay): void =>
    useRippleStore.setState({ way, drag: null, sweep: null, hover: null });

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

type Shown = "drag" | "sweep" | "drawn" | "swept" | "hover" | "meeting";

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
                      {
                          steps: plan.steps,
                          together: plan.together,
                          ends: plan.ends,
                          every: plan.every,
                          inWave: plan.inWave,
                          drawn: plan.drawn,
                          rings: plan.rings,
                          lines: plan.lines,
                          eachLine: plan.eachLine,
                      },
                      ...s.orders.filter((o) => o.steps !== plan.steps),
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

/** Who a line drawn from performer `start` can go through, and the ripple whose order it changes */
export function threadAbout(
    target: RippleTarget,
    start: number,
): { readonly ids: readonly number[]; readonly ripple: ShownRipple | null } {
    const ripple = [target.ripple, target.join].find((r) =>
        r?.windows.has(start),
    );
    if (ripple) return { ids: membersOf(ripple, target), ripple };
    if (target.ids.includes(start)) return { ids: target.ids, ripple: null };
    // Others than those selected: whoever it goes through ripples by themselves
    return {
        ids: [...target.at.keys()].filter(
            (id) => id === start || !target.windows.get(id)?.rippled,
        ),
        ripple: null,
    };
}

/** How far a box stands clear of the performers it goes round: in steps, and on screen in pixels */
const PAD_STEPS = 1.5;
const PAD_PX = 26;

const padOf = (step: number, zoom: number): number =>
    Math.max(step * PAD_STEPS, PAD_PX / Math.max(zoom, 1e-9));

/** The box over the performers the tool is about, and where they stand */
export interface ShownBox {
    readonly box: Box;
    readonly at: ReadonlyMap<number, XY>;
    /** The shape drawn by hand the box goes round; its own edge is what is pulled across */
    readonly outline?: readonly XY[];
    /** The point a ring goes out from across them: then nothing of the box is shown */
    readonly center?: XY;
}

/**
 * What a ring dropped at `point` goes out across: the performers the tool is about, else everyone on
 * the page in no ripple yet. One picked alone has nobody to follow, so it's then their whole ripple.
 * Within `reach` of a performer it starts from where they stand. `null` with fewer than two to go.
 */
export function dropAt(
    target: RippleTarget,
    point: XY,
    reach: number,
): ShownBox | null {
    const some = aboutAt(target);
    const about = some.size > 1 ? some : aboutAt({ ...target, ids: [] });
    const at =
        about.size > 0
            ? about
            : new Map(
                  [...target.at].filter(
                      ([id]) => !target.windows.get(id)?.rippled,
                  ),
              );
    if (at.size < 2) return null;
    const on = nearestTo(point, at, reach);
    return {
        box: boxRound([...at.values()], 0)!,
        at,
        center: on === null ? point : at.get(on)!,
    };
}

/** `shape` with its box turned to `turn`: round the same performers, or the shape drawn */
export const turnedTo = (
    shape: ShownBox,
    turn: number,
    step: number,
    zoom: number,
): ShownBox => ({
    ...shape,
    box: shape.outline
        ? boxRound([...shape.outline, ...shape.at.values()], 0, turn)!
        : boxRound([...shape.at.values()], padOf(step, zoom), turn)!,
});

/**
 * What to pull a side of, for the way it's drawn: the box as it was drawn or turned while it still
 * holds just the performers the tool is about, else one round them; or the shape drawn round them.
 * None round one alone, and none for an order or a point. `step` is a step in field units, and `zoom`
 * screen pixels to one.
 */
export function shownBox(
    { target, drawn, way }: Pick<RippleState, "target" | "drawn" | "way">,
    step: number,
    zoom: number,
): ShownBox | null {
    if (way === "order" || way === "point") return null;
    const own =
        drawn &&
        drawn.on === editWindow() &&
        (drawn.outline !== undefined) === (way === "shape")
            ? drawn
            : null;
    // Just drawn: those in it are being selected
    if (!target) return own;
    const at = aboutAt(target);
    if (
        own &&
        keyOf([...own.at.keys()]) === keyOf([...at.keys()]) &&
        [...at.values()].every((p) => inBox(own.box, p))
    )
        return { box: own.box, at, outline: own.outline };
    if (way === "shape" || at.size < 2) return null;
    const box = boxRound([...at.values()], padOf(step, zoom));
    return box && { box, at };
}

/** Where the performers the tool is about stand: those selected, else everyone in the ripple */
export function aboutAt(target: RippleTarget): Map<number, XY> {
    const { ids, ripple } = target;
    const about =
        ids.length > 0 ? ids : ripple ? membersOf(ripple, target) : [];
    return new Map(
        about.flatMap((id) => {
            const p = target.at.get(id);
            return p ? [[id, p] as const] : [];
        }),
    );
}
