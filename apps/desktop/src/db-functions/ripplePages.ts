import { eq, inArray, isNotNull } from "drizzle-orm";
import { schema } from "@/global/database/db";
import { isWholeTiming } from "@/timeline/timelineRows";
import {
    missedArrival,
    ripplePages,
    type LayeredPagedRow,
} from "@/timeline/moveRipple";
import { text, textList } from "@/timeline/timelineText";
import type { DbConnection, DbTransaction } from "./types";
import { refuse } from "./timelineErrors";
import { marcherLabels, readPageBoxes } from "./timelineMoveNames";
import { memberRowsWhere, type MemberRow } from "./timelineMemberRows";
import type { BeatRange } from "./timelineMembership";

/**
 * Which page each ripple is on (docs/timeline/ui.md UI-29), for every edit that has to tell a
 * page's own ripple from one that only runs into the page: an edit on a page is about its own,
 * and leaves the others whole, with their performers finishing before they go on.
 */

/** Every row of the performers in a ripple */
const readPagedRows = async (
    db: DbConnection | DbTransaction,
): Promise<LayeredPagedRow[]> => {
    const A = schema.timeline_assignments;
    const T = schema.timeline_transitions;
    const rippling = db
        .select({ id: A.marcher_id })
        .from(A)
        .where(isNotNull(A.path_timing));
    const rows = await db
        .select({
            marcherId: A.marcher_id,
            timelineId: T.timeline_id,
            start: A.start_beat,
            end: A.end_beat,
            layer: A.layer,
            pathTiming: A.path_timing,
        })
        .from(A)
        .innerJoin(T, eq(A.transition_id, T.id))
        .where(inArray(A.marcher_id, rippling))
        .all();
    return rows.map(({ pathTiming, ...row }) => ({
        ...row,
        whole: isWholeTiming(pathTiming),
    }));
};

/** The page box each ripple in the show is on (`ripplePages`), by timeline id */
export const readRipplePages = async (
    db: DbConnection | DbTransaction,
): Promise<Map<number, BeatRange>> => {
    const rows = await readPagedRows(db);
    if (rows.length === 0) return new Map();
    const boxes = await readPageBoxes(db);
    return new Map(
        [...ripplePages(rows, boxes)].map(([id, index]) => [id, boxes[index]!]),
    );
};

/** Each ripple row's page before an edit, by who it is of and its counts (`rowKey`) */
export type RipplePagesBefore = ReadonlyMap<string, BeatRange>;

const rowKey = (r: LayeredPagedRow) => `${r.marcherId}:${r.start}:${r.end}`;

const pagesByRow = async (
    tx: DbTransaction,
): Promise<{ pages: RipplePagesBefore; boxes: readonly BeatRange[] }> => {
    const rows = await readPagedRows(tx);
    if (rows.length === 0) return { pages: new Map(), boxes: [] };
    const boxes = await readPageBoxes(tx);
    const pages = ripplePages(rows, boxes);
    return {
        pages: new Map(
            rows.flatMap((r) => {
                const page = r.whole ? pages.get(r.timelineId) : undefined;
                return page === undefined ? [] : [[rowKey(r), boxes[page]!]];
            }),
        ),
        boxes,
    };
};

/** What `keepRipplesOnTheirPages` needs from before an edit's function runs */
export const readRipplePagesBefore = async (
    tx: DbTransaction,
): Promise<RipplePagesBefore> => (await pagesByRow(tx)).pages;

/**
 * Refuses the edit just written when a ripple is on another page after it though its page and its
 * counts are as they were: with its first ones gone, or the next page's move, it would be the next
 * page's, and go when that page is deleted. Run by `transactionWithHistory` around every edit, so
 * no edit has to think of it.
 */
export const keepRipplesOnTheirPages = async (
    tx: DbTransaction,
    before: RipplePagesBefore,
): Promise<void> => {
    if (before.size === 0) return;
    const { pages, boxes } = await pagesByRow(tx);
    for (const [key, page] of pages) {
        const was = before.get(key);
        if (
            was &&
            was.start !== page.start &&
            boxes.some((b) => b.start === was.start && b.end === was.end)
        )
            refuse(text.t("timeline.refusals.moveRipple.restOtherPage"));
    }
};

/** Every ripple row, or `marcherIds`' only, with the page box its ripple is on */
export const rippleRowsOf = async (
    db: DbConnection | DbTransaction,
    marcherIds?: readonly number[],
): Promise<{ row: MemberRow; page: BeatRange }[]> => {
    const pages = await readRipplePages(db);
    if (pages.size === 0) return [];
    const chosen = marcherIds && new Set(marcherIds);
    const rows = await memberRowsWhere(
        db,
        inArray(schema.timeline_transitions.timeline_id, [...pages.keys()]),
    );
    return rows
        .filter(
            (r) =>
                isWholeTiming(r.assignment.path_timing) &&
                (!chosen || chosen.has(r.assignment.marcher_id)),
        )
        .map((row) => ({ row, page: pages.get(row.timeline.id)! }));
};

/** The page box each ripple row in the show is on (`readRipplePages`), by assignment id */
export const readRippleRowPages = async (
    db: DbConnection | DbTransaction,
): Promise<Map<number, BeatRange>> =>
    new Map(
        (await rippleRowsOf(db)).map(({ row, page }) => [
            row.assignment.id,
            page,
        ]),
    );

/** "T1, T2 and 3 more", for a refusal */
export const named = async (tx: DbTransaction, ids: readonly number[]) => {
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

/**
 * Which of `marcherIds` haven't arrived where a ripple of the page that ends at `flag`, or of one
 * before it, takes them by then: still on their way, or yet to leave. Where one is drawn there
 * isn't its spot on the page, so an edit at the flag can't set it.
 */
export const stillRipplingAt = async (
    tx: DbTransaction,
    flag: number,
    marcherIds: readonly number[],
): Promise<number[]> =>
    [
        ...new Set(
            (await rippleRowsOf(tx, marcherIds))
                .filter(
                    ({ row, page }) =>
                        page.end <= flag && row.assignment.end_beat > flag,
                )
                .map(({ row }) => row.assignment.marcher_id),
        ),
    ].sort((a, b) => a - b);

/** Refuses moving `marcherIds` at a count they are still on their way at (`stillRipplingAt`) */
export const refuseStillRippling = async (
    tx: DbTransaction,
    marcherIds: readonly number[],
): Promise<never> =>
    refuse(
        text.t("timeline.refusals.moveRipple.onTheWay", {
            count: marcherIds.length,
            marchers: await named(tx, marcherIds),
        }),
    );

/**
 * Those of `marcherIds` a ripple keeps from ever getting where a later move of theirs goes, since it
 * outlasts that move (`missedArrival`).
 */
export const readMissedArrivals = async (
    tx: DbTransaction,
    marcherIds: readonly number[],
): Promise<number[]> => {
    const rows = await readPagedRows(tx);
    if (rows.length === 0) return [];
    const boxes = await readPageBoxes(tx);
    const pages = ripplePages(rows, boxes);
    return [...new Set(marcherIds)]
        .filter((id) =>
            missedArrival(
                rows.filter((r) => r.marcherId === id),
                boxes,
                pages,
            ),
        )
        .sort((a, b) => a - b);
};

/**
 * Refuses the edit just written when it is what keeps one of `marcherIds` from getting somewhere
 * (`readMissedArrivals`): `already` are those it was so for before it.
 */
export const refuseMissedArrivals = async (
    tx: DbTransaction,
    marcherIds: readonly number[],
    already: readonly number[],
): Promise<void> => {
    const missing = (await readMissedArrivals(tx, marcherIds)).filter(
        (id) => !already.includes(id),
    );
    if (missing.length > 0)
        refuse(
            text.t("timeline.refusals.moveRipple.missesNext", {
                count: missing.length,
                marchers: await named(tx, missing),
            }),
        );
};

/**
 * Puts the ripples `marcherIds` are still finishing when `range` starts above their other moves
 * over it, and above `layer`, so a move over the range lets them finish and then catches up, as
 * when the ripple is made after it. The earliest page's goes on top: it finishes first.
 */
export const letRipplesFinish = async (
    tx: DbTransaction,
    marcherIds: readonly number[],
    range: BeatRange,
    layer = 0,
): Promise<void> => {
    const A = schema.timeline_assignments;
    const finishing = (await rippleRowsOf(tx, marcherIds))
        .filter(
            ({ row: { assignment: a }, page }) =>
                page.end <= range.start &&
                a.end_beat > range.start &&
                a.end_beat < range.end,
        )
        .sort((a, b) => b.page.start - a.page.start);
    if (finishing.length === 0) return;
    const rows = await tx
        .select()
        .from(A)
        .where(inArray(A.marcher_id, [...marcherIds]))
        .all();
    for (const { row } of finishing) {
        const own = rows.find((a) => a.id === row.assignment.id)!;
        const top = Math.max(
            layer,
            ...rows
                .filter(
                    (o) =>
                        o.id !== own.id &&
                        o.marcher_id === own.marcher_id &&
                        o.start_beat < own.end_beat &&
                        o.end_beat > own.start_beat,
                )
                .map((o) => o.layer),
        );
        if (own.layer > top) continue;
        own.layer = top + 1;
        await tx.update(A).set({ layer: own.layer }).where(eq(A.id, own.id));
    }
};
