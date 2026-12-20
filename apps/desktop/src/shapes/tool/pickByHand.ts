import { create } from "zustand";
import type { FieldModeDrawing } from "@/field/editor/fieldEditor";
import type { PointerKind } from "@/field/editor/pointerThresholds";
import type { NudgeArgs } from "@/shortcuts/definitions";
import type { OrderChoice } from "../assign";
import { currentShapeField, shapeContextFor } from "../field/shapeFieldContext";
import { drillNumbers } from "../field/fieldModeBase";
import type { XY } from "../types";
import {
    changedPairs,
    drop,
    freshBoard,
    markAt,
    match,
    stepMark,
    type PickBoard,
} from "./pickBoard";
import { formInterval, guessRun } from "./pickNext";
import { updateTool, useShapeToolStore } from "./shapeToolStore";
import { toolEnvFor } from "./toolEnv";
import {
    layOutByHand,
    pinPairs,
    slotsOf,
    startsOf,
    undo,
    type ToolState,
} from "./toolMachine";

/**
 * Picking who goes where by hand (09-who-goes-where.md, 2026-12-05). Outside React, like the shape
 * tool's store; the shape's field mode hands presses here while a session is on.
 *
 * Everyone always has a spot and a walk to it: By hand corrects the walks the chosen option
 * already drew. One spot is marked. A click on a marcher (where they start) gives them the marked
 * spot, and whoever stood there takes theirs; a drag from a marcher onto any spot trades the same
 * way, or with Shift held slides everyone between over one. After two clicks in a row the rest of
 * the run is guessed (`pickNext.ts`) for Tab to take whole. The rules are the board's
 * (`pickBoard.ts`); this is the session: what was set by hand, the mark, the run of clicks and
 * what undo needs. The guess, the hover preview and the drawing are worked out from those each
 * time they're asked for, never kept.
 */

/** What the session was before a change, and how many of the shape's undo steps the change made */
interface PickStep {
    readonly hand: readonly number[];
    readonly mark: number | null;
    readonly dir: 1 | -1;
    readonly clicks: readonly number[];
    readonly saved: number;
}

export interface PickSession {
    /** The spots (slots) set by hand in this session, lowest first */
    readonly hand: readonly number[];
    /** The marked spot, which the next marcher clicked takes; null once every spot is set */
    readonly mark: number | null;
    /** The way the mark goes on after a match */
    readonly dir: 1 | -1;
    /** The marchers clicked one after another: the run the guess goes on from */
    readonly clicks: readonly number[];
    /** Each change made in this session, for undo, last last */
    readonly steps: readonly PickStep[];
    /** The marcher (by index) whose start the pointer is on */
    readonly hover: number | null;
    /**
     * A press on a marcher's start, held: the marcher, where the pointer is, whether it has left
     * the start (a drag, not a click) and the spot in its reach
     */
    readonly drag: {
        readonly marcher: number;
        readonly at: XY;
        readonly moved: boolean;
        readonly over: number | null;
    } | null;
}

export const usePickStore = create<{ session: PickSession | null }>(() => ({
    session: null,
}));

const set = (session: PickSession | null) => usePickStore.setState({ session });

/**
 * What a session is about: the open shape, or a selected placed one (09-who-goes-where.md). Its
 * marchers and spots by index, who stands where, and how changes and undo reach the shape.
 */
export interface PickSubject {
    readonly about: "open" | "placed";
    /** Where the marchers start (their ghosts) and the shape's spots, on the field */
    points(): { marchers: XY[]; spots: XY[] } | null;
    /** Each marcher's spot (slot), by index */
    assignment(): readonly number[];
    /** Each marcher's id, by index */
    ids(): readonly number[];
    /**
     * Marcher and spot pairs laid on the shape, in order, as one undo step. Whether it made one
     * (pairs already standing that way change nothing)
     */
    pair(pairs: readonly (readonly [number, number])[]): boolean;
    /** The shape's last undo step taken back */
    undo(): void;
    /**
     * Who goes where set By hand, everyone held where they stand (owner, 2026-12-01: By hand is an
     * option of its own, chosen like the others), as one undo step. Nothing when it already is.
     * Whether it made a step
     */
    hand(): boolean;
    /**
     * Everyone laid out again by `choice`, the shape staying By hand, as one undo step. Whether it
     * made one
     */
    layOut(choice: OrderChoice): boolean;
}

/** The open shape in the shape tool */
const openSubject: PickSubject = {
    about: "open",
    points() {
        const tool = useShapeToolStore.getState().tool;
        return tool ? pointsOf(tool) : null;
    },
    assignment: () => useShapeToolStore.getState().tool?.assignment ?? [],
    ids: () =>
        useShapeToolStore.getState().tool?.marchers.map((m) => m.id) ?? [],
    pair(pairs) {
        return changesTool((t, ctx) =>
            pinPairs(t, pairs as [number, number][], ctx),
        );
    },
    undo: () => updateTool(undo),
    hand() {
        return changesTool((t, ctx) =>
            t.order === "hand" || !t.assignment
                ? t
                : pinPairs(
                      t,
                      t.assignment.map((slot, m) => [m, slot] as const),
                      ctx,
                  ),
        );
    },
    layOut: (choice) => changesTool((t, ctx) => layOutByHand(t, choice, ctx)),
};

/** The open shape changed by `change`; whether it did */
function changesTool(
    change: (
        tool: ToolState,
        ctx: ReturnType<typeof shapeContextFor>,
    ) => ToolState,
): boolean {
    const field = currentShapeField();
    if (!field) return false;
    const before = useShapeToolStore.getState().tool;
    updateTool((t) => change(t, shapeContextFor(field)));
    return useShapeToolStore.getState().tool !== before;
}

/** The session's subject while one is on */
let subject: PickSubject | null = null;

/** The selected placed shape's subject, when one is selected and can be picked on */
let placedSubject: (() => PickSubject | null) | null = null;

/**
 * The session started with a press on a marcher's start, still held (`pressToPick`): when it ends
 * having changed nothing, picking ends with it, as if it never started. It sets By hand with its
 * first change, not before
 */
let enteredByPress = false;

/**
 * The selected placed shape's subject maker (`liveBoxMode`), or null with none selected. A session
 * on a placed shape that's no longer the one selected ends.
 */
export function setPlacedPickSubject(
    make: (() => PickSubject | null) | null,
): void {
    placedSubject = make;
}

/** The subject of the session on, if any */
export const pickSubject = (): PickSubject | null =>
    usePickStore.getState().session ? subject : null;

const fresh = (on: PickSubject): PickSession => ({
    ...sessionOf(freshBoard(on.assignment(), on.points()?.spots.length ?? 0)),
    steps: [],
    hover: null,
    drag: null,
});

const sessionOf = (
    board: Pick<PickBoard, "hand" | "mark" | "dir" | "clicks">,
) => ({
    hand: board.hand,
    mark: board.mark,
    dir: board.dir,
    clicks: board.clicks,
});

/** The session's board, on the shape as it is now */
const boardOf = (s: PickSession, on: PickSubject): PickBoard => ({
    assignment: on.assignment(),
    ...sessionOf(s),
});

// A session about the open shape ends when the shape closes, or is drawn again from nothing
useShapeToolStore.subscribe((state) => {
    if (
        subject?.about === "open" &&
        (!state.tool || state.tool.params === null)
    )
        stopPicking();
});

/** Whether picking by hand is on */
export const isPicking = (): boolean =>
    usePickStore.getState().session !== null;

/** The shape picking could start on now: the open one once drawn, else the selected placed one */
function subjectToPickOn(): PickSubject | null {
    const tool = useShapeToolStore.getState().tool;
    if (tool) return tool.params === null || tool.gesture ? null : openSubject;
    return placedSubject?.() ?? null;
}

/**
 * Picking by hand turned on, or off when it's on. On the open shape once drawn, with nothing under
 * way, else on the selected placed shape when it has a move to pick for.
 */
export function togglePicking(): void {
    if (usePickStore.getState().session) {
        stopPicking();
        return;
    }
    const on = subjectToPickOn();
    if (!on) return;
    subject = on;
    set(fresh(on));
    // Picking by hand is choosing By hand: it's the setting from the start, picks or not
    on.hand();
}

/**
 * A press on a marcher's start with a shape open or selected and not picked on yet
 * (09-who-goes-where.md, 2026-12-05): picking starts with that press, so its click gives the
 * marcher the marked spot and its drag trades. False, starting nothing, where no start is in
 * reach or there's nothing to pick on. The shape's mode asks only where none of the shape's own
 * gestures takes the press.
 */
export function pressToPick(at: XY, kind: PointerKind = "mouse"): boolean {
    if (usePickStore.getState().session) return false;
    const on = subjectToPickOn();
    const points = on?.points();
    if (!on || !points) return false;
    pointerKind = kind;
    if (nearest(points.marchers, at, reach()) === null) return false;
    subject = on;
    enteredByPress = true;
    set(fresh(on));
    pressPick(at, kind);
    return true;
}

/** Done: the matches made stay */
export function stopPicking(): void {
    enteredByPress = false;
    if (usePickStore.getState().session) set(null);
    subject = null;
}

/** Whether Undo has anything to take back: a change made in this session */
export const canUndoPick = (s: PickSession | null): boolean =>
    s !== null && s.steps.length > 0;

/**
 * Backspace and the bar's Undo: the last change of this session taken back (a match, a drag, a
 * slide, a run taken, an option chosen), with what was set by hand and the mark as they were.
 * With nothing done this session, nothing: Backspace never undoes an earlier edit
 */
export function undoPick(): void {
    const s = usePickStore.getState().session;
    const step = s?.steps.at(-1);
    if (!s || !step) return;
    set({
        ...s,
        hand: step.hand,
        mark: step.mark,
        dir: step.dir,
        clicks: step.clicks,
        steps: s.steps.slice(0, -1),
        hover: null,
        drag: null,
    });
    for (let i = 0; i < step.saved; i++) subject?.undo();
}

/** Undo while picking: as Backspace, and with nothing done this session, the shape's undo */
export function undoPickOrShape(): void {
    const s = usePickStore.getState().session;
    if (!s) return;
    if (s.steps.length > 0) undoPick();
    else subject?.undo();
}

/**
 * The session and the shape taken to `next`, as one step: the marchers whose spot changed are
 * laid on the shape together (one undo step there), and undo brings back the session as it was.
 * Nothing when nothing changed
 */
function commit(s: PickSession, on: PickSubject, next: PickBoard): PickSession {
    const before = boardOf(s, on);
    const pairs = changedPairs(before.assignment, next.assignment);
    if (
        pairs.length === 0 &&
        next.mark === before.mark &&
        next.dir === before.dir &&
        sameList(next.hand, before.hand) &&
        sameList(next.clicks, before.clicks)
    )
        return s;
    // A change that moves nobody (a marcher clicked for the spot they hold) still sets By hand,
    // where picking began with a press and nothing has set it yet
    const saved = (pairs.length > 0 && on.pair(pairs)) || on.hand() ? 1 : 0;
    return {
        ...s,
        ...sessionOf(next),
        steps: [...s.steps, { ...sessionOf(before), saved }],
    };
}

const sameList = (a: readonly number[], b: readonly number[]) =>
    a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * The rest of the run, were every guess taken (`guessRun`): shown dashed, and what Tab takes.
 * Worked out once for the session and shape as they are, so a hover or a drag only redraws
 */
function runOf(
    s: PickSession,
    on: PickSubject,
): ReturnType<typeof guessRun> | null {
    if (s.clicks.length < 2 || s.mark === null) return null;
    const points = on.points();
    if (!points) return null;
    const assignment = on.assignment();
    if (
        lastRun &&
        lastRun.points === points &&
        lastRun.hand === s.hand &&
        lastRun.clicks === s.clicks &&
        lastRun.mark === s.mark &&
        lastRun.dir === s.dir &&
        sameList(lastRun.assignment, assignment)
    )
        return lastRun.run;
    if (lastInterval?.marchers !== points.marchers)
        lastInterval = {
            marchers: points.marchers,
            interval: formInterval(points.marchers),
        };
    const run = guessRun(
        boardOf(s, on),
        points.marchers,
        points.spots.length,
        lastInterval.interval,
    );
    lastRun = {
        points,
        hand: s.hand,
        clicks: s.clicks,
        mark: s.mark,
        dir: s.dir,
        assignment,
        run,
    };
    return run;
}

let lastRun: {
    points: object;
    hand: readonly number[];
    clicks: readonly number[];
    mark: number | null;
    dir: 1 | -1;
    assignment: readonly number[];
    run: ReturnType<typeof guessRun>;
} | null = null;
let lastInterval: { marchers: readonly XY[]; interval: number } | null = null;

/** How many marchers the guessed run would place: what Tab takes, 0 with no guess */
export function guessedCount(s: PickSession | null): number {
    return s && subject ? (runOf(s, subject)?.pairs.length ?? 0) : 0;
}

/** Tab: the whole run guessed taken, as one step. Nothing with no guess shown */
export function acceptNextPick(): void {
    const s = usePickStore.getState().session;
    const on = subject;
    if (!s || !on || s.drag) return;
    const run = runOf(s, on);
    if (!run || run.pairs.length === 0) return;
    set(commit({ ...s, hover: null }, on, run.end));
}

/**
 * An option chosen in the Who goes where menu while picking: everyone laid out by it again, what
 * was set by hand cleared, and picking goes on from the first spot. The shape stays By hand. One
 * step, which Undo takes back
 */
export function layOutPicks(choice: OrderChoice): void {
    const s = usePickStore.getState().session;
    const on = subject;
    if (!s || !on || choice === "hand") return;
    const before = sessionOf(s);
    const saved = on.layOut(choice) ? 1 : 0;
    set({
        ...fresh(on),
        steps: [...s.steps, { ...before, saved }],
    });
}

/** The arrows: the mark one spot down (-1) or up (1) the shape, going that way from now on */
export function stepPickMark(dir: 1 | -1): void {
    const s = usePickStore.getState().session;
    const on = subject;
    const spots = on?.points()?.spots.length;
    if (!s || !on || spots === undefined || s.drag) return;
    const next = stepMark(boardOf(s, on), dir, spots);
    if (next.mark !== s.mark || next.dir !== s.dir)
        set({ ...s, mark: next.mark, dir: next.dir });
}

/** The arrow keys while picking by hand: Left and Right move the mark; Up and Down move nothing */
export function stepPickMarkBy(nudge: NudgeArgs): void {
    if (nudge.direction === "left") stepPickMark(-1);
    else if (nudge.direction === "right") stepPickMark(1);
}

/** Where the marchers start (their ghosts) and the shape's spots, on the field */
function pointsOf(tool: ToolState): { marchers: XY[]; spots: XY[] } | null {
    const field = currentShapeField();
    if (!field || tool.params === null) return null;
    if (lastPoints?.tool !== tool)
        lastPoints = {
            tool,
            points: {
                marchers: startsOf(tool),
                spots: slotsOf(tool, shapeContextFor(field)),
            },
        };
    return lastPoints.points;
}

let lastPoints: {
    tool: ToolState;
    points: { marchers: XY[]; spots: XY[] };
} | null = null;

/** What the last press or hover came from: a finger reaches further than the mouse */
let pointerKind: PointerKind = "mouse";

/** How far from a start or spot a press still takes it, in field units, for the pointer in use */
function reach(): number {
    const field = currentShapeField();
    return field
        ? toolEnvFor(field, undefined, { kind: pointerKind }).hitRadius
        : 0;
}

/** A dragged marcher's line snaps to a spot this many reaches from the pointer */
const DROP_REACHES = 2;

/** The nearest of `points` to `at` within `r`, and how far it is */
function nearest(
    points: readonly XY[],
    at: XY,
    r: number,
): { index: number; d: number } | null {
    let best: { index: number; d: number } | null = null;
    points.forEach((p, index) => {
        const d = Math.hypot(p.x - at.x, p.y - at.y);
        if (d <= r && (!best || d < best.d)) best = { index, d };
    });
    return best;
}

/**
 * A press on the field while a session is on. On a marcher's start it's held, to be a click or a
 * drag when it ends; on a spot it moves the mark there. Where both are in reach the nearer is
 * pressed, a marcher when they're as near
 */
export function pressPick(at: XY, kind: PointerKind = "mouse"): void {
    pointerKind = kind;
    const s = usePickStore.getState().session;
    const on = subject;
    const points = on?.points();
    if (!s || !on || !points) return;
    const r = reach();
    const marcher = nearest(points.marchers, at, r);
    const spot = nearest(points.spots, at, r);
    if (marcher && (!spot || marcher.d <= spot.d)) {
        set({
            ...s,
            hover: null,
            drag: { marcher: marcher.index, at, moved: false, over: null },
        });
        return;
    }
    if (!spot) return;
    const next = markAt(boardOf(s, on), spot.index);
    if (next.mark !== s.mark) set({ ...s, mark: next.mark, dir: next.dir });
}

/** The pointer moved with the button down: a dragged marcher's line follows it, to the spot in reach */
export function movePick(at: XY): void {
    const s = usePickStore.getState().session;
    const points = subject?.points();
    if (!s?.drag || !points) return;
    const from = points.marchers[s.drag.marcher];
    if (!from) return;
    const r = reach();
    const moved = s.drag.moved || Math.hypot(at.x - from.x, at.y - from.y) > r;
    const over = moved
        ? (nearest(points.spots, at, r * DROP_REACHES)?.index ?? null)
        : null;
    set({ ...s, drag: { ...s.drag, at, moved, over } });
}

/**
 * The press ended. A click on a marcher gives them the marked spot; a drag let go on a spot trades
 * them onto it, or with `shift` slides everyone between over one; a drag let go on no spot changes
 * nothing. `click`: it moved less than a click's slop
 */
export function releasePick(
    how: { click?: boolean; shift?: boolean } = {},
): void {
    const s = usePickStore.getState().session;
    const on = subject;
    const entered = enteredByPress;
    enteredByPress = false;
    if (!s || !on) return;
    const spots = on.points()?.spots.length ?? 0;
    const { drag } = s;
    const ended: PickSession = { ...s, drag: null };
    let next = ended;
    if (drag && (how.click || !drag.moved))
        next = commit(ended, on, match(boardOf(s, on), drag.marcher, spots));
    else if (drag && drag.over !== null)
        next = commit(
            ended,
            on,
            drop(boardOf(s, on), drag.marcher, drag.over, !!how.shift, spots),
        );
    if (!entered) {
        set(next);
        return;
    }
    // Started by this press: one that changed nothing leaves no picking behind it
    if (next.steps.length === 0) {
        stopPicking();
        return;
    }
    set(next);
}

/** The press was lost (a second finger, the window): nothing changes */
export function cancelPick(): void {
    const s = usePickStore.getState().session;
    const entered = enteredByPress;
    enteredByPress = false;
    if (!s) return;
    if (entered && s.steps.length === 0) stopPicking();
    else if (s.drag) set({ ...s, drag: null });
}

/**
 * The pointer moved with no button down: the marcher whose start it's on, if any. Whether a press
 * there would do something (it's on a marcher's start or a spot)
 */
export function hoverPick(at: XY | null, kind: PointerKind = "mouse"): boolean {
    if (at) pointerKind = kind;
    const s = usePickStore.getState().session;
    const points = subject?.points();
    if (!s || !points) return false;
    const r = reach();
    const marcher = at ? nearest(points.marchers, at, r) : null;
    const spot = at ? nearest(points.spots, at, r) : null;
    const hover =
        marcher && (!spot || marcher.d <= spot.d) ? marcher.index : null;
    if (hover !== s.hover) set({ ...s, hover });
    return marcher !== null || spot !== null;
}

/** What the session adds to the drawing of the shape it's about; `named`: few enough to name each */
export function pickDrawing(
    named = true,
): FieldModeDrawing["pick"] | undefined {
    const s = usePickStore.getState().session;
    const field = currentShapeField();
    const on = subject;
    if (!s || !field || !on) return undefined;
    const points = on.points();
    if (!points) return undefined;
    const names = drillNumbers(field);
    const ids = on.ids();
    const nameOf = (m: number) => names.get(ids[m] ?? -1) ?? "";
    const assignment = on.assignment();
    const hand = new Set(s.hand);
    const dragging = s.drag?.moved ? s.drag : null;
    // The marcher whose walk stands out: the one dragged, else the one under the pointer
    const focus = dragging?.marcher ?? s.hover;
    // The guess steps aside for a drag
    const run = dragging ? null : runOf(s, on);
    const guessedSpots = new Set(run?.pairs.map(([, slot]) => slot));
    const spotOf = (m: number) => points.spots[assignment[m] ?? -1];
    const lines = points.marchers.flatMap((from, m) => {
        const slot = assignment[m] ?? -1;
        const to = points.spots[slot];
        if (!to) return [];
        const byHand = hand.has(slot);
        // A spot the guess gives to someone shows the guess, not who holds it now
        if (!byHand && guessedSpots.has(slot)) return [];
        return [
            {
                from,
                to,
                hand: byHand,
                ...(focus === m && { strong: true }),
                ...(focus !== null && focus !== m && { faded: true }),
            },
        ];
    });
    const focusSlot = focus === null ? undefined : assignment[focus];
    const hoverTo =
        s.hover !== null && !s.drag && s.mark !== null
            ? points.spots[s.mark]
            : undefined;
    return {
        lines,
        guessed: (run?.pairs ?? []).flatMap(([m, slot]) => {
            const from = points.marchers[m];
            const to = points.spots[slot];
            return from && to ? [{ from, to }] : [];
        }),
        dimmed: focus !== null,
        // Where a click on the marcher under the pointer would send them, when that's a change
        preview:
            s.hover !== null && hoverTo && assignment[s.hover] !== s.mark
                ? { from: points.marchers[s.hover]!, to: hoverTo }
                : null,
        mark:
            s.mark !== null && !dragging
                ? (points.spots[s.mark] ?? null)
                : null,
        spotsHand: points.spots.map((_, slot) => hand.has(slot)),
        handIds: ids.filter((_, m) => hand.has(assignment[m] ?? -1)),
        // Who's who is read where they start
        names: points.marchers.flatMap((at, m) =>
            named || m === focus ? [{ at, text: nameOf(m) }] : [],
        ),
        // At a spot only when it was set by hand, or its marcher is the one pointed at
        spotNames: points.marchers.flatMap((_, m) => {
            const at = spotOf(m);
            const slot = assignment[m] ?? -1;
            if (!at) return [];
            return slot === focusSlot || (named && hand.has(slot))
                ? [{ at, text: nameOf(m) }]
                : [];
        }),
        drag: dragging ? dragDrawing(dragging, points) : null,
    };
}

/** A dragged marcher's line: from where they start to the pointer, or to the spot in its reach */
function dragDrawing(
    drag: NonNullable<PickSession["drag"]>,
    points: { marchers: XY[]; spots: XY[] },
) {
    const over = drag.over !== null ? (points.spots[drag.over] ?? null) : null;
    return { from: points.marchers[drag.marcher]!, to: over ?? drag.at, over };
}

/**
 * `drawing` with the session's picking over it, while one is on: every walk, the mark, the spots
 * in slot order, in place of the shape's own walks and names; its handles and pivot step aside, as
 * presses pick. `named`: few enough marchers to name each where it starts.
 */
export function pickOverlay<D extends FieldModeDrawing>(
    drawing: D,
    named: boolean,
): D {
    const session = usePickStore.getState().session;
    const found = pickDrawing(named);
    const points = subject?.points();
    if (!session || !found || !points) return drawing;
    return {
        ...drawing,
        pick: found,
        spots: points.spots,
        walks: [],
        labels: [],
        handles: [],
        addHandles: [],
        selectedHandles: [],
        barHandles: [],
        knob: undefined,
        centerDot: undefined,
        pivotMark: undefined,
        pivotPreview: undefined,
    };
}
