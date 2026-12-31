import { and, eq, gt, inArray, lt, or } from "drizzle-orm";
import { createResolver, type XY } from "@openmarch/core";
import { schema } from "@/global/database/db";
import {
    isWholeTiming,
    ownWalk,
    readTimelineTables,
    storedWalk,
} from "@/timeline/timelineRows";
import {
    DEFAULT_RIPPLE,
    firstCount,
    MAX_RIPPLE_COUNTS,
    MAX_RIPPLE_GAP,
    onTick,
    readRipple,
    rippleLayers,
    rippleWindows,
    wholeCounts,
    type LayerRow,
    type ReadRipple,
    type RippleTiming,
    type RippleWindow,
} from "@/timeline/moveRipple";
import { SHOW_START_BEAT } from "@/timeline/timeMap";
import { pageTimelineIds } from "@/timeline/timelineViewModel";
import { text } from "@/timeline/timelineText";
import type { DbConnection, DbTransaction } from "./types";
import { transactionWithHistory } from "./history";
import { refuse } from "./timelineErrors";
import { ensureCountsInTransaction } from "./endlessCounts";
import { lockedItemMarcherIdsInTransaction } from "./lockedItems";
import { readPageBoxes } from "./timelineMoveNames";
import {
    letRipplesFinish,
    named,
    readMissedArrivals,
    readRipplePages,
    refuseMissedArrivals,
    refuseRipplesMovedOn,
    rippleRowsOf,
} from "./ripplePages";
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
import {
    deleteTimelinesInTransaction,
    findTimelineByRange,
    rippleTimelineIds,
} from "./timelines";
import { retimeMoveInTransaction } from "./timelineTransitionsInTransaction";
import { markRowTimingModelInTransaction, slotKey } from "./timelineLanes";
import { raiseOtherRows, readResizeInputs } from "./timelineResize";
import {
    removeMarchersFromTimelineInTransaction,
    type BeatRange,
} from "./timelineMembership";

/**
 * Ripples (docs/timeline/ui.md UI-29): the performers of a page's move leave one after another. A
 * ripple is a move of its own whose rows each walk their whole path in their own counts (spec
 * R-5′), and those counts are all that is stored: the order, the counts apart and the counts each
 * are read back from them (`readRipple`), so nothing can disagree with what plays, exports and
 * coordinate sheets say. Everyone still goes where the page sends them.
 *
 * **A ripple may run past its page, on either side.** Its rows go above the page moves they run
 * over (`rippleLayers`), so nobody is cut off: a performer still walking at the flag finishes, and
 * then has the counts left to get to the next page's spot. One that would leave none is refused
 * (`refuseMissedArrivals`).
 */

/** A performer's move on a page, as a ripple takes it. */
export interface RippleCandidate {
    readonly marcherId: number;
    readonly timelineId: number;
    /** The counts it moves over now; in a ripple, maybe from partway through one */
    readonly start: number;
    readonly end: number;
    /** It is in a ripple already */
    readonly rippled: boolean;
    /**
     * Why it can't be rippled: it stands still, follows the leader, is locked, or is in a move that
     * is longer than the page (a flag was put inside it), which would take it all the way at once
     */
    readonly blocked: "still" | "followTheLeader" | "locked" | "longer" | null;
}

const overlap = (a: BeatRange, b: BeatRange) =>
    Math.min(a.end, b.end) - Math.max(a.start, b.start);

const rangeOf = (m: MemberRow): BeatRange => ({
    start: m.timeline.start_beat,
    end: m.timeline.end_beat,
});

/**
 * Each performer's move on the page box `box`: of the moves it has there, the one over most of the
 * page, and the later one of two alike, but a ripple's before any other. A ripple counts on its own page only (`ripplePages`), for
 * everyone in it: one still finishing from the page before isn't this page's, and one who only
 * leaves after the flag is. Performers with no move there stand still and aren't listed.
 */
const readPageRows = async (
    db: DbConnection | DbTransaction,
    box: BeatRange,
): Promise<Map<number, MemberRow>> => {
    const out = new Map<number, MemberRow>();
    const A = schema.timeline_assignments;
    const pages = await readRipplePages(db);
    const here = [...pages].flatMap(([id, page]) =>
        page.start === box.start ? [id] : [],
    );
    const rows = await memberRowsWhere(
        db,
        or(
            and(lt(A.start_beat, box.end), gt(A.end_beat, box.start)),
            inArray(schema.timeline_transitions.timeline_id, here),
        ),
    );
    for (const row of rows) {
        if (
            isWholeTiming(row.assignment.path_timing) &&
            !here.includes(row.timeline.id)
        )
            continue;
        const id = row.assignment.marcher_id;
        const best = out.get(id);
        const ripples = (r: MemberRow) =>
            Number(isWholeTiming(r.assignment.path_timing));
        const more = best
            ? ripples(row) - ripples(best) ||
              overlap(rangeOf(row), box) - overlap(rangeOf(best), box) ||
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
        const rippled = isWholeTiming(a.path_timing);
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
            ...(rippled
                ? ownWalk(a)
                : { start: a.start_beat, end: a.end_beat }),
            rippled,
            blocked: locked.has(marcherId)
                ? "locked"
                : t.path_style === "follow_the_leader"
                  ? "followTheLeader"
                  : still
                    ? "still"
                    : !rippled &&
                        (a.start_beat < box.start || a.end_beat > box.end)
                      ? "longer"
                      : null,
        });
    }
    return out;
}

export type RippleMoveArgs = {
    /** The page's box, `[start, end)` */
    readonly box: BeatRange;
} & (
    | {
          /** Who leaves together, in the order they leave */
          readonly order: readonly (readonly number[])[];
          /** Left out, a ripple these performers are in keeps its own, and a new one starts with the page */
          readonly timing?: RippleTiming;
      }
    | {
          /** The counts each one moves over, where they are set by hand */
          readonly windows: ReadonlyMap<number, RippleWindow>;
      }
);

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
              counts: Math.round(now.counts ?? fresh.counts),
              ...(now.atOnce ? { atOnce: now.atOnce } : {}),
          }
        : fresh;
};

const windowOf = ({ assignment: a }: MemberRow) => ({
    marcherId: a.marcher_id,
    ...ownWalk(a),
});

const refuseTiming = ({ start, gap, counts }: RippleTiming) => {
    const within = (n: number, min: number, max: number) =>
        n >= min && n <= max;
    if (
        !within(gap, 0, MAX_RIPPLE_GAP) ||
        !Number.isInteger(counts) ||
        !within(counts, 1, MAX_RIPPLE_COUNTS) ||
        !Number.isFinite(start)
    )
        refuse(
            `a ripple can't start at ${start}, ${gap} apart, ${counts} each`,
        );
    // Beat 0 has no length, so nobody leaves before beat 1
    if (start < SHOW_START_BEAT)
        refuse(text.t("timeline.refusals.moveRipple.beforeShow"));
};

/** Refuses counts set by hand that nobody could move over */
const refuseWindows = (windows: ReadonlyMap<number, RippleWindow>) => {
    const all = [...windows.values()];
    if (
        !all.every(
            ({ start, end }) =>
                Number.isFinite(start) &&
                Number.isFinite(end) &&
                onTick(end - start) >= 1,
        )
    )
        refuse("everyone in a ripple moves for a count or longer");
    if (all.some(({ start }) => start < SHOW_START_BEAT))
        refuse(text.t("timeline.refusals.moveRipple.beforeShow"));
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
        ["longer", "timeline.refusals.moveRipple.longer"],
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
            keepPaths: true,
        })
    ).timeline.id;
};

/** The timelines that are pages' own moves (UI-25) */
const pageMoveIds = async (tx: DbTransaction): Promise<Set<number>> => {
    const timelines = await tx.select().from(schema.timelines).all();
    const ripples = await rippleTimelineIds(tx);
    return pageTimelineIds(
        timelines.map((t) => ({
            id: t.id,
            start: t.start_beat,
            end: t.end_beat,
            ripple: ripples.has(t.id),
        })),
        await readPageBoxes(tx),
    );
};

/** The lowest layer each of `rows` fits on, by assignment id: where a page's own move sits */
const freeLayers = (
    rows: readonly (LayerRow & { readonly id: number })[],
    others: readonly LayerRow[],
): Map<number, number> =>
    new Map(
        rows.map((a) => {
            const taken = new Set(
                others
                    .filter(
                        (o) => o.marcherId === a.marcherId && overlap(o, a) > 0,
                    )
                    .map((o) => o.layer),
            );
            let layer = 0;
            while (taken.has(layer)) layer += 1;
            return [a.id, layer];
        }),
    );

/**
 * Writes each performer's counts (`windows`) into move `timelineId`, whose range becomes `range`,
 * above whatever page moves they now run over; or, taking the ripple out (`rippled` false), back
 * under them.
 */
const writeWindows = async (
    tx: DbTransaction,
    timelineId: number,
    range: BeatRange,
    windows: ReadonlyMap<number, RippleWindow>,
    rippled = true,
) => {
    const inputs = (await readResizeInputs(tx, timelineId))!;
    const placed = inputs.own.map((a) => ({
        ...a,
        ...wholeCounts(windows.get(a.marcherId)!),
    }));
    const raised = rippled
        ? rippleLayers(placed, inputs.others)
        : { layers: freeLayers(placed, inputs.others) };
    if ("blocked" in raised)
        refuse(text.t("timeline.refusals.moveRipple.inTheWay"));
    await raiseOtherRows(tx, raised.layers, inputs.own);
    await retimeMoveInTransaction({
        tx,
        timeline: (await readTimeline(tx, timelineId))!,
        ...range,
        rowTo: (a) => {
            const walk = storedWalk(windows.get(a.marcher_id)!);
            return {
                ...walk,
                layer: raised.layers.get(a.id) ?? a.layer,
                path_timing: rippled ? walk.path_timing : null,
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
 * a second move of theirs on this page. A ripple of a later page that leaves early may: this one
 * finishes first.
 */
const refuseMovedAfter = async (
    tx: DbTransaction,
    box: BeatRange,
    rows: ReadonlyMap<number, MemberRow>,
    windows: ReadonlyMap<number, RippleWindow>,
) => {
    const A = schema.timeline_assignments;
    const free = new Set([...rows.values()].map((r) => r.assignment.id));
    for (const { row, page } of await rippleRowsOf(tx, [...rows.keys()]))
        if (page.start >= box.end) free.add(row.assignment.id);
    const others = await tx
        .select()
        .from(A)
        .where(and(lt(A.start_beat, box.end), gt(A.end_beat, box.start)))
        .all();
    const moved = others
        .filter((o) => !free.has(o.id))
        .filter((o) => {
            const w = windows.get(o.marcher_id);
            return w !== undefined && o.end_beat > wholeCounts(w).end;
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
 * Puts performers, whose moves on the page `box` are `rows`, into one move over `range` with the
 * counts of `windows`, out of the moves they share with others. Returns that move. Refused when it
 * leaves others in a ripple that would then be another page's.
 */
const gatherIntoRipple = async (
    tx: DbTransaction,
    {
        box,
        rows,
        range,
        windows,
    }: {
        box: BeatRange;
        rows: ReadonlyMap<number, MemberRow>;
        range: BeatRange;
        windows: ReadonlyMap<number, RippleWindow>;
    },
): Promise<number> => {
    const byMove = new Map<number, number[]>();
    for (const [id, row] of rows)
        byMove.set(row.timeline.id, [
            ...(byMove.get(row.timeline.id) ?? []),
            id,
        ]);
    let into: number | undefined;
    /** The page's ripples some of them left, with others still in them */
    const left = new Map<number, BeatRange>();
    for (const [timelineId, members] of byMove) {
        const own = await ownMove(tx, timelineId, members);
        if (own !== timelineId) left.set(timelineId, box);
        await writeWindows(tx, own, range, windows);
        if (into === undefined) {
            into = own;
            continue;
        }
        await moveInto(tx, own, into);
    }
    await refuseRipplesMovedOn(tx, left);
    return into!;
};

/**
 * Ripples performers' moves on a page: those in `order[0]` leave first, the next `gap` counts
 * later, and each walks its whole move in `counts` counts. They leave the page's move for one of
 * their own (a split by marcher, UI-25), and performers already in a ripple are put in this one.
 * Where they go, and by what path, stays. With `windows` each one's counts are given instead.
 *
 * Refused (`E-ARGS`), and nothing written: nobody named, or someone twice; someone who stands
 * still, follows the leader or is locked; a split a shape or an order won't allow; a ripple another
 * move of theirs is in the way of; and one that outlasts a later move of theirs.
 */
export async function rippleMovesInTransaction({
    tx,
    box,
    ...plan
}: RippleMoveArgs & { tx: DbTransaction }): Promise<RippleMoveResult> {
    const byHand = "windows" in plan;
    const steps = byHand
        ? [[...plan.windows.keys()]]
        : plan.order.filter((step) => step.length > 0);
    const ids = steps.flat();
    if (ids.length === 0) refuse(text.t("timeline.refusals.moveRipple.nobody"));
    if (new Set(ids).size !== ids.length)
        refuse("a performer appears more than once in the ripple");
    const all = await readPageRows(tx, box);
    // Whoever keeps the counts they have isn't being changed, so may be locked
    const kept = (id: number) => {
        const a = all.get(id)?.assignment;
        const w = byHand ? plan.windows.get(id) : undefined;
        if (!a || !w || !isWholeTiming(a.path_timing)) return false;
        const now = ownWalk(a);
        return now.start === w.start && now.end === w.end;
    };
    await refuseBlocked(
        tx,
        box,
        ids.filter((id) => !kept(id)),
    );
    const rows = new Map(ids.map((id) => [id, all.get(id)!]));
    let windows: ReadonlyMap<number, RippleWindow>;
    if (byHand) {
        windows = plan.windows;
        refuseWindows(windows);
    } else {
        const timing = plan.timing ?? timingOf([...rows.values()], box);
        refuseTiming(timing);
        windows = rippleWindows(steps, timing);
    }
    const already = await readMissedArrivals(tx, ids);
    await refuseMovedAfter(
        tx,
        box,
        rows,
        new Map([...windows].filter(([id]) => !kept(id))),
    );
    const range = {
        start: Math.floor(
            Math.min(...[...windows.values()].map((w) => w.start)),
        ),
        end: Math.ceil(Math.max(...[...windows.values()].map((w) => w.end))),
    };
    await ensureCountsInTransaction({ tx, through: range.end });
    await markRowTimingModelInTransaction(tx);

    const into = await gatherIntoRipple(tx, { box, rows, range, windows });
    await refuseMissedArrivals(tx, ids, already);
    // Set so far from the page's start that it would be read as another page's (`ripplePages`)
    if (byHand && (await readRipplePages(tx)).get(into)?.start !== box.start)
        refuse(text.t("timeline.refusals.moveRipple.otherPage"));
    return {
        timelineId: into,
        marcherIds: ids,
        ripple: readRipple(
            [...windows].map(([marcherId, w]) => ({ marcherId, ...w })),
        )!,
    };
}

/**
 * The ripple `args` ask for when it is there already, so there is nothing to write: a count stepped
 * up and down again, or the same side pulled twice
 */
async function rippleAsAsked(
    db: DbConnection,
    { box, ...plan }: RippleMoveArgs,
): Promise<RippleMoveResult | null> {
    const ids =
        "windows" in plan ? [...plan.windows.keys()] : plan.order.flat();
    const all = await readPageRows(db, box);
    const rows = ids.flatMap((id) => all.get(id) ?? []);
    const timelineId = rows[0]?.timeline.id;
    if (timelineId === undefined || rows.length !== ids.length) return null;
    const ripple = await readRippleMove(db, timelineId);
    if (!ripple || ripple.windows.size !== ids.length) return null;
    const windows =
        "windows" in plan
            ? plan.windows
            : rippleWindows(
                  plan.order.filter((step) => step.length > 0),
                  plan.timing ?? timingOf(rows, box),
              );
    const same = ids.every((id) => {
        const now = ripple.windows.get(id);
        const asked = windows.get(id);
        return now?.start === asked?.start && now?.end === asked?.end;
    });
    return same ? { timelineId, marcherIds: ids, ripple } : null;
}

/** `rippleMovesInTransaction` as one undoable edit. */
export const rippleMoves = async ({
    db,
    ...args
}: RippleMoveArgs & { db: DbConnection }): Promise<RippleMoveResult> =>
    (await rippleAsAsked(db, args)) ??
    (await transactionWithHistory(db, "rippleMoves", (tx) =>
        rippleMovesInTransaction({ tx, ...args }),
    ));

/**
 * Takes those of `marcherIds` who ripple on the page that ends at `flag` out of their ripple, all
 * of it: the counts it runs before the page or past it too. One the ripple walks into a shape
 * stays. A ripple nobody is left in goes. Returns who left.
 */
export async function leaveRipplesInTransaction(
    tx: DbTransaction,
    flag: number,
    marcherIds: readonly number[],
): Promise<number[]> {
    const rows = (await rippleRowsOf(tx, marcherIds))
        .filter(({ page }) => page.end === flag)
        .map(({ row }) => row)
        .filter((r) => r.transition.dest_shape_id === null);
    const from = new Map<number, number[]>();
    for (const r of rows)
        from.set(r.timeline.id, [
            ...(from.get(r.timeline.id) ?? []),
            r.assignment.marcher_id,
        ]);
    for (const [timelineId, ids] of from) {
        await removeMarchersFromTimelineInTransaction({
            tx,
            timelineId,
            marcherIds: ids,
        });
        if ((await memberRows(tx, timelineId)).length === 0)
            await deleteTimelinesInTransaction({
                tx,
                timelineIds: new Set([timelineId]),
            });
    }
    return rows.map((r) => r.assignment.marcher_id);
}

/**
 * Runs `remove`, which takes performers out of the show. A ripple whose first ones went, and whose
 * others leave so late that they'd be read as another page's, then leaves when it did before:
 * those left close up, as counts nobody leaves on are no part of a ripple.
 */
export async function closeRipplesUp<T>(
    tx: DbTransaction,
    remove: () => Promise<T>,
): Promise<T> {
    const led = new Map<number, { page: BeatRange; start: number }>();
    for (const { row, page } of await rippleRowsOf(tx)) {
        const { start } = ownWalk(row.assignment);
        const first = led.get(row.timeline.id)?.start ?? start;
        led.set(row.timeline.id, { page, start: Math.min(first, start) });
    }
    const result = await remove();
    if (led.size === 0) return result;
    const pages = await readRipplePages(tx);
    for (const [timelineId, { page, start }] of led) {
        const now = pages.get(timelineId);
        if (!now || now.start === page.start) continue;
        const ripple = (await readRippleMove(tx, timelineId))!;
        const sooner = ripple.start - start;
        await writeWindows(
            tx,
            timelineId,
            {
                start: Math.floor(start),
                end: Math.ceil(ripple.end - sooner),
            },
            new Map(
                [...ripple.windows].map(([id, w]) => [
                    id,
                    { start: w.start - sooner, end: w.end - sooner },
                ]),
            ),
        );
    }
    return result;
}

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
    if (!(await readRippleMove(db, timelineId))) return null;
    return (await readRipplePages(db)).get(timelineId) ?? null;
};

export interface RemoveRippleArgs {
    readonly timelineId: number;
    /** Those to take out; left out, everyone */
    readonly only?: readonly number[];
}

/**
 * Takes the ripple out of move `timelineId`: its performers leave and arrive with the page again,
 * back in the page's own move, and still go where they went. Refused (`E-ARGS`) for a move that
 * is no ripple, and for a locked performer. With `only`, just those of them, and the rest ripple
 * on as they were.
 */
export async function removeRippleInTransaction({
    tx,
    timelineId: ripplesIn,
    only,
}: RemoveRippleArgs & { tx: DbTransaction }): Promise<{
    marcherIds: number[];
}> {
    const ripple = await readRippleMove(tx, ripplesIn);
    const box = await readRippleBox(tx, ripplesIn);
    if (!ripple || !box) refuse(`timeline ${ripplesIn} is not a ripple`);
    const marcherIds = ripple.order
        .flat()
        .filter((id) => !only || only.includes(id));
    if (marcherIds.length === 0)
        refuse(text.t("timeline.refusals.moveRipple.nobody"));
    const locked = await lockedItemMarcherIdsInTransaction(tx, marcherIds);
    if (locked.size > 0)
        refuse(
            text.t("timeline.refusals.moveRipple.lockedIn", {
                count: locked.size,
                marchers: await named(
                    tx,
                    [...locked].sort((a, b) => a - b),
                ),
            }),
        );
    const timelineId = await ownMove(tx, ripplesIn, marcherIds);
    const page = await findTimelineByRange(tx, box);
    const range = { start: box.start, end: box.end };
    await writeWindows(
        tx,
        timelineId,
        range,
        new Map(marcherIds.map((id) => [id, range])),
        false,
    );
    if (page) await moveInto(tx, timelineId, page.id);
    // The only move over the page is the page's own, which has no name
    else
        await tx
            .update(schema.timelines)
            .set({ name: null })
            .where(eq(schema.timelines.id, timelineId));
    // One still in the ripple of the page before finishes it first
    await letRipplesFinish(tx, marcherIds, range);
    if (timelineId !== ripplesIn)
        await refuseRipplesMovedOn(tx, new Map([[ripplesIn, box]]));
    return { marcherIds };
}

/** `removeRippleInTransaction` as one undoable edit. */
export const removeRipple = async ({
    db,
    ...args
}: RemoveRippleArgs & { db: DbConnection }): Promise<{
    marcherIds: number[];
}> =>
    await transactionWithHistory(db, "removeRipple", (tx) =>
        removeRippleInTransaction({ tx, ...args }),
    );
