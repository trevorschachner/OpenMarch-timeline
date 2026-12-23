import { and, eq, inArray, ne, notInArray } from "drizzle-orm";
import { schema } from "@/global/database/db";
import { text, type TimelineText } from "@/timeline/timelineText";
import { DbConnection, DbTransaction } from "./types";
import { transactionWithHistory } from "./history";
import { refuse } from "./timelineErrors";
import { setTimelineRangeInTransaction } from "./timelineTransitionsInTransaction";
import { updateTimelineAssignmentsInTransaction } from "./timelineAssignments";
import { pageTakeoverRefusal, readPageBoxes } from "./timelineMoveNames";
import { pageTimelineIds } from "@/timeline/timelineViewModel";
import { ensureCountsInTransaction } from "./endlessCounts";
import { SHOW_START_BEAT } from "@/timeline/timeMap";
import { isWholeTiming } from "@/timeline/timelineRows";
import { rowInNewRange } from "@/timeline/rowRange";

/**
 * Resizing a move: dragging a clip's start or end edge changes its timeline's range
 * (docs/timeline/research/resize-move). Destinations are absolute (D-5) and progress runs to the
 * transition's end (R-5), so a resize stretches the move: the set stays at the end and the path
 * is re-timed. The write is the R-E1 procedure (`setTimelineRangeInTransaction`); this module
 * adds the limits a drag stops at, so the procedure never meets a row it would reject.
 */

/** The largest beat a row may hold (spec I-N2). */
const MAX_BEAT = 2147483647;

/** Why an edge can't go further. */
export type TimelineResizeStop =
    /** The edge reached the show's start or the largest beat */
    | { readonly kind: "show" }
    /** The move would be shorter than one beat */
    | { readonly kind: "minimum" }
    /**
     * Another move on the same marchers, at the same or a higher layer, starts or ends here
     * (resize-move E3, E5): growing over it would collide (E-A3) or be cut short by it (R-2)
     */
    | {
          readonly kind: "move";
          readonly timelineId: number;
          readonly start: number;
          readonly end: number;
      }
    /** A marcher joins or leaves this move partway, here (resize-move E7) */
    | { readonly kind: "member"; readonly beat: number };

export interface TimelineResizeBound {
    readonly beat: number;
    readonly stop: TimelineResizeStop;
}

/** How far each edge of a timeline can be dragged, in spec beats, with why it stops there. */
export interface TimelineResizeLimits {
    readonly timelineId: number;
    readonly start: number;
    readonly end: number;
    /** The start edge: `min.beat ≤ start′ ≤ max.beat` (with the end where it is) */
    readonly startEdge: {
        readonly min: TimelineResizeBound;
        readonly max: TimelineResizeBound;
    };
    /** The end edge: `min.beat ≤ end′ ≤ max.beat` (with the start where it is) */
    readonly endEdge: {
        readonly min: TimelineResizeBound;
        readonly max: TimelineResizeBound;
    };
    /**
     * The ranges of other stored timelines that share a marcher with this one; a resize can't land
     * on one (resize-move E8; spec §6.2 L-4: one marcher can't have two moves over the same
     * counts). A move with none of the same marchers may share a range (UI-25, owner 2026-10-18),
     * except a page's own move this one would take over (`pageTakeover`, `pageMoveTakenOver`)
     */
    readonly taken: readonly {
        readonly timelineId: number;
        readonly start: number;
        readonly end: number;
        /** Landing here would make this move the page's own move (`pageMoveTakenOver`) */
        readonly pageTakeover?: boolean;
    }[];
}

/** An assignment row, as the limits read it. */
export interface ResizeRow {
    readonly marcherId: number;
    readonly start: number;
    readonly end: number;
    readonly layer: number;
    /** The marcher walks its whole path in these counts (R-5′), as in a ripple */
    readonly whole?: boolean;
}

/** A row of the same marchers in another timeline. */
export interface ResizeOtherRow extends ResizeRow {
    readonly id?: number;
    readonly timelineId: number;
    /**
     * The row is in a page's own timeline (the one its page box stands for, UI-25). A move grows
     * over those whatever their layer: it goes above them (`growOverLayers`), and the page's
     * move for that marcher catches up after it (owner, 2026-10-16). Another ripple's rows count
     * as one too, so two ripples can overlap
     */
    readonly pageMove?: boolean;
}

/**
 * Whether row `a` of a move over `range` may be raised over a page's own moves: not when the
 * marcher has another row over the move at a higher layer, which the raised row would then
 * override (that row may be a page's own move too). Both `timelineResizeLimits` and
 * `growOverLayers` follow it, so a resize never raises a row it wasn't let through for.
 */
const canRiseOverPageMoves = (
    a: ResizeRow,
    others: readonly ResizeOtherRow[],
    range: { readonly start: number; readonly end: number },
): boolean =>
    !others.some(
        (o) =>
            o.marcherId === a.marcherId &&
            o.layer > a.layer &&
            o.start < range.end &&
            range.start < o.end,
    );

const tighter = (
    current: TimelineResizeBound,
    beat: number,
    stop: TimelineResizeStop,
    lower: boolean,
): TimelineResizeBound =>
    (lower ? beat > current.beat : beat < current.beat)
        ? { beat, stop }
        : current;

/**
 * The limits for resizing the timeline `[start, end)` whose assignment rows are `own`, given the
 * same marchers' rows in other timelines (`others`) and those timelines' ranges (`taken`).
 * Pure; `readTimelineResizeLimits` reads its inputs.
 *
 * - **Start edge.** It stays before the end (one beat minimum) and can't pass a row that starts
 *   later than the move (E7), or empty a row anchored at the start that ends early. Growing
 *   earlier, it stops at the end of another row of a moved marcher at the same or a higher layer
 *   (E5). Rows at lower layers are grown over: the move overrides them (E4).
 * - **A ripple's rows** (`whole`, R-5′) follow both edges, so an edge stops where someone would have
 *   less than one count to move, or would themselves reach another move.
 * - **End edge.** The mirror image, stopping at the start of such a row (E3). It stays after
 *   beat 1, show time 0, so a move starting on the zero-length beat 0 keeps a count (fork #1764).
 *
 * Rows that already overlap the move never limit it (E6): only rows wholly on the far side of the
 * edge do.
 *
 * A page's own moves (`pageMove`) don't stop an edge either, whatever their layer (owner,
 * 2026-10-16, for a move split off a page, which sits on the page's layer): the resize puts the
 * marcher's row above them (`growOverLayers`). Unless the marcher has another row over the move
 * at a higher layer than its own, which the raised row would then override: then they stop it
 * as any move does.
 */
// eslint-disable-next-line max-lines-per-function
export function timelineResizeLimits({
    timelineId,
    start,
    end,
    own,
    others,
    taken,
}: {
    timelineId: number;
    start: number;
    end: number;
    own: readonly ResizeRow[];
    others: readonly ResizeOtherRow[];
    taken: TimelineResizeLimits["taken"];
}): TimelineResizeLimits {
    const ranges = new Map(taken.map((t) => [t.timelineId, t]));
    const moveStop = (o: ResizeOtherRow): TimelineResizeStop => {
        const range = ranges.get(o.timelineId);
        return {
            kind: "move",
            timelineId: o.timelineId,
            start: range?.start ?? o.start,
            end: range?.end ?? o.end,
        };
    };
    let startMin: TimelineResizeBound = { beat: 0, stop: { kind: "show" } };
    let startMax: TimelineResizeBound = {
        beat: end - 1,
        stop: { kind: "minimum" },
    };
    // At least one count, and beat 1 is show time 0 as beat 0 is: a move from the show's start
    // ends at beat 2 or later (fork #1764)
    let endMin: TimelineResizeBound = {
        beat: Math.max(start, SHOW_START_BEAT) + 1,
        stop: { kind: "minimum" },
    };
    let endMax: TimelineResizeBound = {
        beat: MAX_BEAT,
        stop: { kind: "show" },
    };
    for (const a of own) {
        const minimum = { kind: "minimum" } as const;
        if (a.whole) {
            const counts = a.end - a.start;
            startMax = tighter(startMax, start + counts - 1, minimum, false);
            endMin = tighter(endMin, end - counts + 1, minimum, true);
        }
        // A ripple's row is that much inside the move's edges, and moves with them
        const lead = a.whole ? a.start - start : 0;
        const tail = a.whole ? end - a.end : 0;
        const anchoredStart = a.whole || a.start === start;
        const anchoredEnd = a.whole || a.end === end;
        // E7: rows that don't touch an edge stay put (R-E1), so an edge can't cross them, and a
        // row anchored at one edge mustn't become empty
        if (!anchoredStart)
            startMax = tighter(
                startMax,
                a.start,
                { kind: "member", beat: a.start },
                false,
            );
        else if (!anchoredEnd)
            startMax = tighter(
                startMax,
                a.end - 1,
                { kind: "member", beat: a.end },
                false,
            );
        if (!anchoredEnd)
            endMin = tighter(
                endMin,
                a.end,
                { kind: "member", beat: a.end },
                true,
            );
        else if (!anchoredStart)
            endMin = tighter(
                endMin,
                a.start + 1,
                { kind: "member", beat: a.start },
                true,
            );
        const canRise = canRiseOverPageMoves(
            a,
            others,
            a.whole ? a : { start, end },
        );
        // E3, E5: the marcher's other moves that would collide or win over the grown part
        for (const o of others) {
            if (o.marcherId !== a.marcherId || o.layer < a.layer) continue;
            if (o.pageMove && canRise) continue;
            if (anchoredStart && o.end <= start + lead)
                startMin = tighter(startMin, o.end - lead, moveStop(o), true);
            if (anchoredEnd && o.start >= end - tail)
                endMax = tighter(endMax, o.start + tail, moveStop(o), false);
        }
    }
    return {
        timelineId,
        start,
        end,
        startEdge: { min: startMin, max: startMax },
        endEdge: { min: endMin, max: endMax },
        taken,
    };
}

/** `timelineResizeLimits`' inputs for a stored timeline, read; `null` if it doesn't exist. */
// eslint-disable-next-line max-lines-per-function
export async function readResizeInputs(
    db: DbConnection | DbTransaction,
    timelineId: number,
): Promise<{
    timelineId: number;
    start: number;
    end: number;
    own: (ResizeRow & { id: number })[];
    others: ResizeOtherRow[];
    taken: TimelineResizeLimits["taken"];
} | null> {
    const L = schema.timelines;
    const T = schema.timeline_transitions;
    const A = schema.timeline_assignments;
    const timeline = await db
        .select()
        .from(L)
        .where(eq(L.id, timelineId))
        .get();
    if (!timeline) return null;
    const transitionIds = (
        await db
            .select({ id: T.id })
            .from(T)
            .where(eq(T.timeline_id, timelineId))
            .all()
    ).map((t) => t.id);
    const own =
        transitionIds.length === 0
            ? []
            : await db
                  .select()
                  .from(A)
                  .where(inArray(A.transition_id, transitionIds))
                  .all();
    const marcherIds = [...new Set(own.map((a) => a.marcher_id))];
    const others =
        marcherIds.length === 0
            ? []
            : await db
                  .select({
                      id: A.id,
                      marcherId: A.marcher_id,
                      start: A.start_beat,
                      end: A.end_beat,
                      layer: A.layer,
                      timelineId: T.timeline_id,
                      pathTiming: A.path_timing,
                  })
                  .from(A)
                  .innerJoin(T, eq(A.transition_id, T.id))
                  .where(
                      and(
                          inArray(A.marcher_id, marcherIds),
                          transitionIds.length === 0
                              ? undefined
                              : notInArray(A.transition_id, transitionIds),
                      ),
                  )
                  .all();
    const taken = (
        await db
            .select({ timelineId: L.id, start: L.start_beat, end: L.end_beat })
            .from(L)
            .where(ne(L.id, timelineId))
            .all()
    ).map((t) => ({ timelineId: t.timelineId, start: t.start, end: t.end }));
    const pages = pageTimelineIds(
        [
            ...taken.map((t) => ({ id: t.timelineId, ...t })),
            {
                id: timelineId,
                start: timeline.start_beat,
                end: timeline.end_beat,
            },
        ],
        await readPageBoxes(db),
    );
    return {
        timelineId,
        start: timeline.start_beat,
        end: timeline.end_beat,
        own: own.map((a) => ({
            id: a.id,
            marcherId: a.marcher_id,
            start: a.start_beat,
            end: a.end_beat,
            layer: a.layer,
            ...(isWholeTiming(a.path_timing) ? { whole: true } : {}),
        })),
        others: others.map(({ pathTiming, ...o }) =>
            pages.has(o.timelineId) || isWholeTiming(pathTiming)
                ? { ...o, pageMove: true }
                : o,
        ),
        // Only moves with one of the same marchers: the rest may share the range (L-4). But not a
        // newer page's own move, which landing on its counts would take over (UI-25)
        taken: taken.flatMap((t) =>
            others.some((o) => o.timelineId === t.timelineId)
                ? [t]
                : pages.has(t.timelineId) && timelineId < t.timelineId
                  ? [{ ...t, pageTakeover: true }]
                  : [],
        ),
    };
}

/** Reads `timelineResizeLimits`' inputs for a stored timeline. `null` if it doesn't exist. */
export async function readTimelineResizeLimits(
    db: DbConnection | DbTransaction,
    timelineId: number,
): Promise<TimelineResizeLimits | null> {
    const inputs = await readResizeInputs(db, timelineId);
    return inputs && timelineResizeLimits(inputs);
}

/**
 * The layer each of a resized move's rows goes to (by assignment id), for the rows the new range
 * grows over a page's own moves at the same or a higher layer: one above the highest of them, so
 * the move overrides them there and the page's move catches up after it (R-5). Rows that grow
 * over nothing of the kind keep their layer, and so do rows that can't rise
 * (`canRiseOverPageMoves`): they grow underneath, as over any higher move, and
 * `timelineResizeLimits` stopped their edges at the page moves beyond.
 */
export function growOverLayers(
    own: readonly (ResizeRow & { readonly id: number })[],
    others: readonly ResizeOtherRow[],
    from: { readonly start: number; readonly end: number },
    to: { readonly start: number; readonly end: number },
): Map<number, number> {
    const out = new Map<number, number>();
    for (const a of own) {
        if (!canRiseOverPageMoves(a, others, a.whole ? a : from)) continue;
        // The part of the new range this row gains (R-E1: rows anchored at a moved edge follow it)
        const next = rowInNewRange(a, from, to);
        const grown: { start: number; end: number }[] = [];
        if (next.start < a.start)
            grown.push({ start: next.start, end: a.start });
        if (next.end > a.end) grown.push({ start: a.end, end: next.end });
        let layer = a.layer;
        for (const o of others)
            if (
                o.pageMove &&
                o.marcherId === a.marcherId &&
                o.layer >= a.layer &&
                grown.some((g) => o.start < g.end && g.start < o.end)
            )
                layer = Math.max(layer, o.layer + 1);
        if (layer !== a.layer) out.set(a.id, layer);
    }
    return out;
}

/**
 * The layer each of a ripple's rows needs at the counts it is given (`rows`), by assignment id, for
 * those that need another, or the move in the way (`blocked`). Rows go above a page's own moves
 * and other ripples they run over (`ResizeOtherRow.pageMove`), as a grown move does
 * (`growOverLayers`), so nobody is cut off: they finish, then the other move catches up. A row
 * stays under a move already above it that began earlier and ends sooner: that one finishes first,
 * and goes a layer up itself (its row is in `layers` too) when there is no room under it.
 */
export function rippleLayers(
    rows: readonly (ResizeRow & { readonly id: number })[],
    others: readonly ResizeOtherRow[],
): { layers: Map<number, number> } | { blocked: ResizeOtherRow } {
    const layers = new Map<number, number>();
    const meet = (a: ResizeRow, b: ResizeRow) =>
        a.start < b.end && b.start < a.end;
    for (const a of rows) {
        const theirs = others.filter((o) => o.marcherId === a.marcherId);
        const over = theirs.filter((o) => o.layer >= a.layer && meet(o, a));
        const first = over.filter(
            (o) => o.layer > a.layer && o.start < a.start && o.end < a.end,
        );
        const under = over.filter((o) => !first.includes(o));
        if (under.length === 0) continue;
        const layer = Math.max(...under.map((o) => o.layer)) + 1;
        const blocked = under.find((o) => !o.pageMove);
        if (blocked) return { blocked };
        layers.set(a.id, layer);
        let above = layer;
        for (const o of [...first].sort((x, y) => x.layer - y.layer)) {
            above += 1;
            if (o.layer >= above) break;
            const inTheWay = theirs.find(
                (x) =>
                    !first.includes(x) &&
                    x.layer > o.layer &&
                    x.layer <= above &&
                    meet(x, o),
            );
            if (!o.pageMove || o.id === undefined || inTheWay)
                return { blocked: inTheWay ?? o };
            layers.set(o.id, above);
        }
    }
    return { layers };
}

/**
 * Writes the layers `rippleLayers` gave rows of other moves than the ripple's own (`own`), highest
 * first, so no two of a marcher's rows meet on a layer in between.
 */
export async function raiseOtherRows(
    tx: DbTransaction,
    layers: ReadonlyMap<number, number>,
    own: readonly { readonly id: number }[],
): Promise<void> {
    const mine = new Set(own.map((a) => a.id));
    const A = schema.timeline_assignments;
    for (const [id, layer] of [...layers].sort((a, b) => b[1] - a[1]))
        if (!mine.has(id))
            await tx.update(A).set({ layer }).where(eq(A.id, id));
}

/**
 * Why `[start, end)` is outside `limits`, as a sentence for a toast (translated where it is shown);
 * `null` when it fits.
 */
export function timelineResizeRefusal(
    limits: TimelineResizeLimits,
    start: number,
    end: number,
): TimelineText | null {
    if (!Number.isInteger(start) || !Number.isInteger(end))
        return text.t("timeline.refusals.resize.wholeCounts");
    if (end <= start) return text.t("timeline.refusals.resize.minimum");
    const outside = (edge: TimelineResizeLimits["startEdge"], beat: number) =>
        beat < edge.min.beat
            ? edge.min
            : beat > edge.max.beat
              ? edge.max
              : null;
    const bound =
        (start !== limits.start && outside(limits.startEdge, start)) ||
        (end !== limits.end && outside(limits.endEdge, end));
    if (bound) {
        switch (bound.stop.kind) {
            case "show":
                return text.t("timeline.refusals.resize.pastShow");
            case "minimum":
                return text.t("timeline.refusals.resize.minimum");
            case "move":
                return text.t("timeline.refusals.resize.moveInTheWay");
            case "member":
                return text.t("timeline.refusals.resize.memberChange");
        }
    }
    const same = limits.taken.find((t) => t.start === start && t.end === end);
    if (same)
        return same.pageTakeover
            ? pageTakeoverRefusal()
            : text.t("timeline.refusals.resize.sameCounts");
    return null;
}

export interface ResizeTimelineResult {
    readonly timelineId: number;
    readonly from: { readonly start: number; readonly end: number };
    readonly to: { readonly start: number; readonly end: number };
}

/**
 * Changes a timeline's range to `[start, end)` (resize-move): every transition it owns and every
 * row anchored at a moved edge follow (R-E1). Refused (`E-ARGS`, nothing written) when the range
 * is outside `timelineResizeLimits`, or is the range of another timeline with one of the same
 * marchers (L-4).
 */
export async function resizeTimelineInTransaction({
    tx,
    timelineId,
    start,
    end,
}: {
    tx: DbTransaction;
    timelineId: number;
    start: number;
    end: number;
}): Promise<ResizeTimelineResult> {
    const inputs = await readResizeInputs(tx, timelineId);
    if (!inputs) refuse(`timeline ${timelineId} does not exist`);
    const limits = timelineResizeLimits(inputs);
    const from = { start: limits.start, end: limits.end };
    if (start === from.start && end === from.end)
        return { timelineId, from, to: from };
    const refusal = timelineResizeRefusal(limits, start, end);
    if (refusal) refuse(refusal);
    // Over a page's own moves the rows go above them first, so the new range overlaps nothing on
    // their layer (I-A3) and overrides those moves there
    const raised = growOverLayers(inputs.own, inputs.others, from, {
        start,
        end,
    });
    if (raised.size > 0)
        await updateTimelineAssignmentsInTransaction({
            tx,
            modifiedAssignments: [...raised].map(([id, layer]) => ({
                id,
                layer,
            })),
        });
    // A move may run past the show's end; the counts it lands on are stored (endless counts)
    await ensureCountsInTransaction({ tx, through: end });
    await setTimelineRangeInTransaction({ tx, timelineId, start, end });
    return { timelineId, from, to: { start, end } };
}

/**
 * `resizeTimelineInTransaction` as one undoable edit. A range equal to the current one (an edge
 * dropped where it started) opens no edit and returns `null`.
 */
export async function resizeTimeline({
    db,
    timelineId,
    start,
    end,
}: {
    db: DbConnection;
    timelineId: number;
    start: number;
    end: number;
}): Promise<ResizeTimelineResult | null> {
    const current = await db
        .select()
        .from(schema.timelines)
        .where(eq(schema.timelines.id, timelineId))
        .get();
    if (current && current.start_beat === start && current.end_beat === end)
        return null;
    return await transactionWithHistory(db, "resizeTimeline", (tx) =>
        resizeTimelineInTransaction({ tx, timelineId, start, end }),
    );
}
