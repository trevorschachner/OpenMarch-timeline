import { and, eq, gt, inArray, lt } from "drizzle-orm";
import { createResolver, type XY } from "@openmarch/core";
import { schema } from "@/global/database/db";
import {
    isWholeTiming,
    readTimelineTables,
    WHOLE_PATH_TIMING,
} from "@/timeline/timelineRows";
import {
    DEFAULT_RIPPLE,
    firstCount,
    MAX_RIPPLE_COUNTS,
    MAX_RIPPLE_GAP,
    readRipple,
    ripplePages,
    rippleWindows,
    type PagedRow,
    type ReadRipple,
    type RippleTiming,
    type RippleWindow,
} from "@/timeline/moveRipple";
import { SHOW_START_BEAT } from "@/timeline/timeMap";
import { pageTimelineIds } from "@/timeline/timelineViewModel";
import { text, textList } from "@/timeline/timelineText";
import type { DbConnection, DbTransaction } from "./types";
import { transactionWithHistory } from "./history";
import { refuse } from "./timelineErrors";
import { ensureCountsInTransaction } from "./endlessCounts";
import { lockedItemMarcherIdsInTransaction } from "./lockedItems";
import {
    marcherLabels,
    pageMoveTakenOver,
    pageTakeoverRefusal,
    readPageBoxes,
} from "./timelineMoveNames";
import {
    memberRows,
    memberRowsWhere,
    readTimeline,
    type MemberRow,
} from "./timelineMemberRows";
import { samePosition } from "./timelineMoves";
import {
    moveTransitionsTo,
    splitMarchersIntoNewMoveInTransaction,
} from "./timelineSplitMoves";
import { moveShapeRecipesInTransaction } from "./shapeRecipes";
import { deleteTimelinesInTransaction, timelinesWithRange } from "./timelines";
import { retimeMoveInTransaction } from "./timelineTransitionsInTransaction";
import { markRowTimingModelInTransaction, slotKey } from "./timelineLanes";
import {
    raiseOtherRows,
    readResizeInputs,
    rippleLayers,
} from "./timelineResize";
import type { BeatRange } from "./timelineMembership";

/**
 * Ripples (docs/timeline/ui.md UI-29): the performers of a page's move leave one after another. A
 * ripple is a move of its own whose rows each walk their whole path in their own counts (spec
 * R-5′), and those counts are all that is stored: the order, the counts apart and the counts each
 * are read back from them (`readRipple`), so nothing can disagree with what plays, exports and
 * coordinate sheets say. Everyone still goes where the page sends them.
 *
 * **A ripple may run past its page, on either side.** Its rows go above the page moves they run
 * over (`rippleLayers`), so nobody is cut off: a performer still walking at the flag finishes, and
 * then has the counts left to get to the next page's spot.
 */

/** A performer's move on a page, as a ripple takes it. */
export interface RippleCandidate {
    readonly marcherId: number;
    readonly timelineId: number;
    /** The counts it moves over now */
    readonly start: number;
    readonly end: number;
    /** It is in a ripple already */
    readonly rippled: boolean;
    /** Why it can't be rippled: it stands still, follows the leader, or is locked */
    readonly blocked: "still" | "followTheLeader" | "locked" | null;
}

const overlap = (a: BeatRange, b: BeatRange) =>
    Math.min(a.end, b.end) - Math.max(a.start, b.start);

const rangeOf = (m: MemberRow): BeatRange => ({
    start: m.timeline.start_beat,
    end: m.timeline.end_beat,
});

/** The page box each ripple row of performers `marcherIds` is on (`ripplePages`), by row id */
const readRipplePages = async (
    db: DbConnection | DbTransaction,
    marcherIds: readonly number[],
): Promise<Map<number, BeatRange>> => {
    const A = schema.timeline_assignments;
    const boxes = await readPageBoxes(db);
    const rows = await db
        .select()
        .from(A)
        .where(inArray(A.marcher_id, [...marcherIds]))
        .all();
    const byMarcher = new Map<number, PagedRow[]>();
    for (const row of rows)
        byMarcher.set(row.marcher_id, [
            ...(byMarcher.get(row.marcher_id) ?? []),
            {
                id: row.id,
                start: row.start_beat,
                end: row.end_beat,
                whole: isWholeTiming(row.path_timing),
            },
        ]);
    const out = new Map<number, BeatRange>();
    for (const own of byMarcher.values())
        for (const [id, index] of ripplePages(own, boxes))
            out.set(id, boxes[index]!);
    return out;
};

/**
 * Each performer's move on the page box `box`: of the moves it has there, the one over most of the
 * page, and the later one of two alike. A ripple counts on its own page only (`ripplePages`): one
 * still finishing from the page before isn't this page's. Performers with no move there stand
 * still and aren't listed.
 */
const readPageRows = async (
    db: DbConnection | DbTransaction,
    box: BeatRange,
): Promise<Map<number, MemberRow>> => {
    const out = new Map<number, MemberRow>();
    const A = schema.timeline_assignments;
    const rows = await memberRowsWhere(
        db,
        and(lt(A.start_beat, box.end), gt(A.end_beat, box.start)),
    );
    const isRipple = (row: MemberRow) =>
        isWholeTiming(row.assignment.path_timing);
    const rippled = rows.filter(isRipple).map((r) => r.assignment.marcher_id);
    const pages =
        rippled.length > 0
            ? await readRipplePages(db, rippled)
            : new Map<number, BeatRange>();
    for (const row of rows) {
        if (isRipple(row) && pages.get(row.assignment.id)?.start !== box.start)
            continue;
        const id = row.assignment.marcher_id;
        const best = out.get(id);
        const more = best
            ? overlap(rangeOf(row), box) - overlap(rangeOf(best), box) ||
              row.assignment.layer - best.assignment.layer
            : 1;
        if (more > 0) out.set(id, row);
    }
    return out;
};

/** Reads who can ripple on the page box `box`, by marcher id (`RippleCandidate`). */
export async function readRippleCandidates(
    db: DbConnection | DbTransaction,
    box: BeatRange,
): Promise<Map<number, RippleCandidate>> {
    const rows = await readPageRows(db, box);
    const out = new Map<number, RippleCandidate>();
    if (rows.size === 0) return out;
    const { snapshot, destinations } = await readTimelineTables(db);
    const resolver = createResolver(snapshot);
    const laned = new Set(
        Object.values(snapshot.lanes ?? {}).map((l) =>
            slotKey(l.transition, l.slot),
        ),
    );
    const locked = await lockedItemMarcherIdsInTransaction(
        db as DbTransaction,
        [...rows.keys()],
    );
    for (const [
        marcherId,
        { assignment: a, transition: t, timeline },
    ] of rows) {
        // Where it is headed: its own spot, or where its slot of a shape has it at the end
        const to: XY =
            destinations.get(t.id)?.get(a.slot_index) ??
            resolver.positionAt(marcherId, a.end_beat);
        // A drawn path may come back to where it began
        const still =
            !laned.has(slotKey(t.id, a.slot_index)) &&
            samePosition(resolver.positionAt(marcherId, a.start_beat), to);
        out.set(marcherId, {
            marcherId,
            timelineId: timeline.id,
            start: a.start_beat,
            end: a.end_beat,
            rippled: isWholeTiming(a.path_timing),
            blocked: locked.has(marcherId)
                ? "locked"
                : t.path_style === "follow_the_leader"
                  ? "followTheLeader"
                  : still
                    ? "still"
                    : null,
        });
    }
    return out;
}

export interface RippleMoveArgs {
    /** The page's box, `[start, end)` */
    readonly box: BeatRange;
    /** Who leaves together, in the order they leave */
    readonly order: readonly (readonly number[])[];
    /** Left out, a ripple these performers are in keeps its own, and a new one starts with the page */
    readonly timing?: RippleTiming;
}

export interface RippleMoveResult {
    readonly timelineId: number;
    readonly marcherIds: readonly number[];
    readonly ripple: ReadRipple;
}

/** The timing these performers' ripple has now, or a new one's (`DEFAULT_RIPPLE`) */
const timingOf = (rows: readonly MemberRow[], box: BeatRange): RippleTiming => {
    const fresh = { ...DEFAULT_RIPPLE, start: firstCount(box) };
    const timelineIds = new Set(rows.map((r) => r.timeline.id));
    const whole = rows.every((r) => isWholeTiming(r.assignment.path_timing));
    const now =
        whole && timelineIds.size === 1 ? readRipple(rows.map(windowOf)) : null;
    return now
        ? {
              start: now.start,
              // One step tells no gap
              gap: now.order.length > 1 ? (now.gap ?? fresh.gap) : fresh.gap,
              counts: now.counts ?? fresh.counts,
          }
        : fresh;
};

const windowOf = ({ assignment: a }: MemberRow) => ({
    marcherId: a.marcher_id,
    start: a.start_beat,
    end: a.end_beat,
});

const refuseTiming = ({ start, gap, counts }: RippleTiming) => {
    const whole = (n: number, min: number, max: number) =>
        Number.isInteger(n) && n >= min && n <= max;
    if (
        !whole(gap, 0, MAX_RIPPLE_GAP) ||
        !whole(counts, 1, MAX_RIPPLE_COUNTS) ||
        !Number.isInteger(start)
    )
        refuse(
            `a ripple can't start at ${start}, ${gap} apart, ${counts} each`,
        );
    // Beat 0 has no length, so nobody leaves before beat 1
    if (start < SHOW_START_BEAT)
        refuse(text.t("timeline.refusals.moveRipple.beforeShow"));
};

/** "T1, T2 and 3 more", for a refusal */
const named = async (tx: DbTransaction, ids: readonly number[]) => {
    const labels = await marcherLabels(tx, ids);
    const names = ids.map((id) => labels.get(id) ?? String(id));
    return textList(
        names.length > 3
            ? [
                  ...names.slice(0, 3),
                  text.t("timeline.where.moreMarchers", {
                      count: names.length - 3,
                  }),
              ]
            : names,
    );
};

/** Refuses performers with nothing to ripple on the page, or who can't (`RippleCandidate`) */
const refuseBlocked = async (
    tx: DbTransaction,
    box: BeatRange,
    ids: readonly number[],
) => {
    const candidates = await readRippleCandidates(tx, box);
    const by = (reason: RippleCandidate["blocked"]) =>
        ids.filter((id) => {
            const c = candidates.get(id);
            return (c ? c.blocked : "still") === reason;
        });
    for (const [reason, key] of [
        ["locked", "timeline.refusals.moveRipple.locked"],
        ["followTheLeader", "timeline.refusals.moveRipple.followTheLeader"],
        ["still", "timeline.refusals.moveRipple.still"],
    ] as const) {
        const blocked = by(reason);
        if (blocked.length > 0)
            refuse(
                text.t(key, {
                    count: blocked.length,
                    marchers: await named(tx, blocked),
                }),
            );
    }
};

/**
 * The move that holds exactly `marcherIds` of move `timelineId`: the move itself when nobody else
 * is in it and it isn't a page's own, else a new one they are split off into.
 */
const ownMove = async (
    tx: DbTransaction,
    timelineId: number,
    marcherIds: readonly number[],
): Promise<number> => {
    const chosen = new Set(marcherIds);
    const everyone = (await memberRows(tx, timelineId)).every((r) =>
        chosen.has(r.assignment.marcher_id),
    );
    if (everyone && !(await pageMoveIds(tx)).has(timelineId)) return timelineId;
    return (
        await splitMarchersIntoNewMoveInTransaction({
            tx,
            timelineId,
            marcherIds,
        })
    ).timeline.id;
};

/** The timelines that are pages' own moves (UI-25) */
const pageMoveIds = async (tx: DbTransaction): Promise<Set<number>> => {
    const timelines = await tx.select().from(schema.timelines).all();
    return pageTimelineIds(
        timelines.map((t) => ({
            id: t.id,
            start: t.start_beat,
            end: t.end_beat,
        })),
        await readPageBoxes(tx),
    );
};

/**
 * Writes each performer's counts (`windows`) into move `timelineId`, whose range becomes `range`,
 * above whatever page moves they now run over.
 */
const writeWindows = async (
    tx: DbTransaction,
    timelineId: number,
    range: BeatRange,
    windows: ReadonlyMap<number, RippleWindow>,
    timing: typeof WHOLE_PATH_TIMING | null = WHOLE_PATH_TIMING,
) => {
    const inputs = (await readResizeInputs(tx, timelineId))!;
    const raised = rippleLayers(
        inputs.own.map((a) => ({ ...a, ...windows.get(a.marcherId)! })),
        inputs.others,
    );
    if ("blocked" in raised)
        refuse(text.t("timeline.refusals.moveRipple.inTheWay"));
    // A ripple taken out (`timing` null) joins the page's move next
    if (timing && (await pageMoveTakenOver(tx, timelineId, range)))
        refuse(pageTakeoverRefusal());
    await raiseOtherRows(tx, raised.layers, inputs.own);
    await retimeMoveInTransaction({
        tx,
        timeline: (await readTimeline(tx, timelineId))!,
        ...range,
        rowTo: (a) => {
            const { start, end } = windows.get(a.marcher_id)!;
            return {
                start_beat: start,
                end_beat: end,
                layer: raised.layers.get(a.id) ?? a.layer,
                path_timing: timing,
            };
        },
    });
};

/** Puts everyone of move `from`, with its shapes, into move `into` over the same counts */
const moveInto = async (tx: DbTransaction, from: number, into: number) => {
    const T = schema.timeline_transitions;
    const theirs = await tx
        .select({ id: T.id })
        .from(T)
        .where(eq(T.timeline_id, from))
        .all();
    await moveTransitionsTo(
        tx,
        theirs.map((t) => t.id),
        into,
    );
    await moveShapeRecipesInTransaction({ tx, from, to: into });
    await deleteTimelinesInTransaction({ tx, timelineIds: new Set([from]) });
};

/**
 * Refuses performers another move has after their ripple takes them to their spot but before the
 * flag, so they'd leave it again: a ripple from the page before that they are still finishing, or
 * a second move of theirs on this page.
 */
const refuseMovedAfter = async (
    tx: DbTransaction,
    box: BeatRange,
    rows: ReadonlyMap<number, MemberRow>,
    windows: ReadonlyMap<number, RippleWindow>,
) => {
    const A = schema.timeline_assignments;
    const own = new Set([...rows.values()].map((r) => r.assignment.id));
    const others = await tx
        .select()
        .from(A)
        .where(and(lt(A.start_beat, box.end), gt(A.end_beat, box.start)))
        .all();
    const moved = others
        .filter((o) => !own.has(o.id))
        .filter((o) => {
            const w = windows.get(o.marcher_id);
            return w !== undefined && o.end_beat > w.end;
        })
        .map((o) => o.marcher_id);
    if (moved.length === 0) return;
    const ids = [...new Set(moved)].sort((a, b) => a - b);
    refuse(
        text.t("timeline.refusals.moveRipple.otherMove", {
            count: ids.length,
            marchers: await named(tx, ids),
        }),
    );
};

/**
 * Ripples performers' moves on a page: those in `order[0]` leave first, the next `gap` counts
 * later, and each walks its whole move in `counts` counts. They leave the page's move for one of
 * their own (a split by marcher, UI-25), and performers already in a ripple are put in this one.
 * Where they go, and by what path, stays.
 *
 * Refused (`E-ARGS`), and nothing written: nobody named, or someone twice; someone who stands
 * still, follows the leader or is locked; a split a shape or an order won't allow; and a ripple
 * another move of theirs is in the way of.
 */
export async function rippleMovesInTransaction({
    tx,
    box,
    order,
    timing,
}: RippleMoveArgs & { tx: DbTransaction }): Promise<RippleMoveResult> {
    const steps = order.filter((step) => step.length > 0);
    const ids = steps.flat();
    if (ids.length === 0) refuse(text.t("timeline.refusals.moveRipple.nobody"));
    if (new Set(ids).size !== ids.length)
        refuse("a performer appears more than once in the ripple");
    await refuseBlocked(tx, box, ids);
    const all = await readPageRows(tx, box);
    const rows = new Map(ids.map((id) => [id, all.get(id)!]));
    const plan = timing ?? timingOf([...rows.values()], box);
    refuseTiming(plan);
    const windows = rippleWindows(steps, plan);
    await refuseMovedAfter(tx, box, rows, windows);
    const range = {
        start: plan.start,
        end: Math.max(...[...windows.values()].map((w) => w.end)),
    };
    await ensureCountsInTransaction({ tx, through: range.end });
    await markRowTimingModelInTransaction(tx);

    const byMove = new Map<number, number[]>();
    for (const [id, row] of rows)
        byMove.set(row.timeline.id, [
            ...(byMove.get(row.timeline.id) ?? []),
            id,
        ]);
    let into: number | undefined;
    for (const [timelineId, members] of byMove) {
        const own = await ownMove(tx, timelineId, members);
        await writeWindows(tx, own, range, windows);
        if (into === undefined) {
            into = own;
            continue;
        }
        await moveInto(tx, own, into);
    }
    return {
        timelineId: into!,
        marcherIds: ids,
        ripple: readRipple(
            [...windows].map(([marcherId, w]) => ({ marcherId, ...w })),
        )!,
    };
}

/** `rippleMovesInTransaction` as one undoable edit. */
export const rippleMoves = async ({
    db,
    ...args
}: RippleMoveArgs & { db: DbConnection }): Promise<RippleMoveResult> =>
    await transactionWithHistory(db, "rippleMoves", (tx) =>
        rippleMovesInTransaction({ tx, ...args }),
    );

/** The ripple move `timelineId` is, or `null` when its performers don't leave on their own counts */
export async function readRippleMove(
    db: DbConnection | DbTransaction,
    timelineId: number,
): Promise<ReadRipple | null> {
    const rows = await memberRows(db, timelineId);
    return rows.length > 0 &&
        rows.every((r) => isWholeTiming(r.assignment.path_timing))
        ? readRipple(rows.map(windowOf))
        : null;
}

/** The page box ripple `timelineId` is on, or `null` for a move that is no ripple */
export const readRippleBox = async (
    db: DbConnection | DbTransaction,
    timelineId: number,
): Promise<BeatRange | null> => {
    const [first] = await memberRows(db, timelineId);
    if (!first || !(await readRippleMove(db, timelineId))) return null;
    const pages = await readRipplePages(db, [first.assignment.marcher_id]);
    return pages.get(first.assignment.id) ?? null;
};

/**
 * Takes the ripple out of move `timelineId`: its performers leave and arrive with the page again,
 * back in the page's own move, and still go where they went. Refused (`E-ARGS`) for a move that
 * is no ripple.
 */
export async function removeRippleInTransaction({
    tx,
    timelineId,
}: {
    tx: DbTransaction;
    timelineId: number;
}): Promise<{ marcherIds: number[] }> {
    const ripple = await readRippleMove(tx, timelineId);
    const box = await readRippleBox(tx, timelineId);
    if (!ripple || !box) refuse(`timeline ${timelineId} is not a ripple`);
    const marcherIds = ripple.order.flat();
    const page = (await timelinesWithRange(tx, box)).find(
        (t) => t.id !== timelineId,
    );
    const range = { start: box.start, end: box.end };
    await writeWindows(
        tx,
        timelineId,
        range,
        new Map(marcherIds.map((id) => [id, range])),
        null,
    );
    if (page) await moveInto(tx, timelineId, page.id);
    // The only move over the page is the page's own, which has no name
    else
        await tx
            .update(schema.timelines)
            .set({ name: null })
            .where(eq(schema.timelines.id, timelineId));
    return { marcherIds };
}

/** `removeRippleInTransaction` as one undoable edit. */
export const removeRipple = async ({
    db,
    timelineId,
}: {
    db: DbConnection;
    timelineId: number;
}): Promise<{ marcherIds: number[] }> =>
    await transactionWithHistory(db, "removeRipple", (tx) =>
        removeRippleInTransaction({ tx, timelineId }),
    );
