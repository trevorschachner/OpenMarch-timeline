import { eq, isNotNull } from "drizzle-orm";
import { schema } from "@/global/database/db";
import { isWholeTiming, ownWalk } from "@/timeline/timelineRows";
import { text } from "@/timeline/timelineText";
import type { DbTransaction } from "./types";
import { refuse } from "./timelineErrors";
import { lockedItemMarcherIdsInTransaction } from "./lockedItems";
import { moveRippleTo } from "./moveRipple";
import { readRipplePages } from "./ripplePages";
import { readNamedPageBoxes } from "./timelineMoveNames";
import type { BeatRange } from "./timelineMembership";

/**
 * Keeps every ripple on its page through edits of something else (docs/timeline/ui.md UI-29). A
 * ripple's page is read from its rows and the show's other moves, so with its first ones gone, or
 * the next page's move, it could be read as the next page's, and go when that page is deleted.
 * `transactionWithHistory` asks this around every edit, so no edit has to think of it.
 */

/** A ripple row, and the page box its ripple is on */
interface KeptRow {
    readonly id: number;
    readonly marcherId: number;
    readonly timelineId: number;
    readonly start: number;
    readonly end: number;
    readonly page: BeatRange | undefined;
}

/** The show's ripples, for `keepRipplesOnTheirPages` */
export interface RipplesNow {
    readonly rows: readonly KeptRow[];
    readonly boxes: readonly (BeatRange & { readonly name: string })[];
}

/** What `keepRipplesOnTheirPages` needs from before an edit's function runs */
export const readRipplesNow = async (
    tx: DbTransaction,
): Promise<RipplesNow> => {
    const A = schema.timeline_assignments;
    const T = schema.timeline_transitions;
    const rows = await tx
        .select({ row: A, timelineId: T.timeline_id })
        .from(A)
        .innerJoin(T, eq(A.transition_id, T.id))
        .where(isNotNull(A.path_timing))
        .all();
    if (rows.length === 0) return { rows: [], boxes: [] };
    const boxes = await readNamedPageBoxes(tx);
    const pages = await readRipplePages(tx, boxes);
    const kept = rows
        .filter(({ row }) => isWholeTiming(row.path_timing))
        .map(({ row, timelineId }) => ({
            id: row.id,
            marcherId: row.marcher_id,
            timelineId,
            ...ownWalk(row),
            page: pages.get(timelineId),
        }));
    return { rows: kept, boxes };
};

/** The same performer's row, with its counts as they were */
const same = (a: KeptRow, b: KeptRow) =>
    a.marcherId === b.marcherId && a.start === b.start && a.end === b.end;

const apart = (a: BeatRange, b: BeatRange) =>
    a.end <= b.start || b.end <= a.start;

/**
 * The ripples now on another page though a row of theirs has the counts it had, with the page they
 * were on. A page that grew, shrank or was cut in two is the same page: only one that shares no
 * count with it is another.
 */
const strayed = (
    before: readonly KeptRow[],
    after: readonly KeptRow[],
): Map<number, BeatRange> => {
    const byId = new Map(before.map((r) => [r.id, r]));
    const out = new Map<number, BeatRange>();
    for (const row of after) {
        const was = byId.get(row.id);
        if (!was?.page || !row.page || !same(was, row)) continue;
        if (apart(was.page, row.page)) out.set(row.timelineId, was.page);
    }
    return out;
};

/**
 * When ripple `timelineId` leaves now that its first ones were taken out of it, so that it leaves
 * when they did: counts nobody leaves on are no part of a ripple. `null` when it isn't for lack of
 * them that it strayed, when they only went into a ripple of their own with their counts, where
 * nobody is to move otherwise, and when someone left in it is locked.
 */
const closesUpTo = async (
    tx: DbTransaction,
    timelineId: number,
    before: readonly KeptRow[],
    after: readonly KeptRow[],
): Promise<number | null> => {
    const left = after.filter((r) => r.timelineId === timelineId);
    const now = Math.min(...left.map((r) => r.start));
    const first = before.filter(
        (r) => r.timelineId === timelineId && r.start < now,
    );
    if (first.length === 0) return null;
    const nowById = new Map(after.map((r) => [r.id, r]));
    if (
        first.some((r) => {
            const on = nowById.get(r.id);
            return on !== undefined && same(on, r);
        })
    )
        return null;
    const locked = await lockedItemMarcherIdsInTransaction(
        tx,
        left.map((r) => r.marcherId),
    );
    return locked.size > 0 ? null : Math.min(...first.map((r) => r.start));
};

/** Names the pages as they are on screen: the edit, which is undone, may have renumbered them */
const refuseStrayed = (
    before: RipplesNow,
    was: BeatRange,
    now: BeatRange,
): never => {
    const nameAt = (flag: number) =>
        before.boxes.find((b) => b.end >= flag)?.name ?? "";
    refuse(
        text.t("timeline.refusals.moveRipple.restOtherPage", {
            page: nameAt(was.end),
            other: nameAt(now.end),
        }),
    );
};

/**
 * Has every ripple the edit just written didn't change stay on its page: one whose first ones were
 * taken out leaves when they did, and an edit that makes one another page's any other way is
 * refused.
 */
export const keepRipplesOnTheirPages = async (
    tx: DbTransaction,
    before: RipplesNow,
): Promise<void> => {
    if (before.rows.length === 0) return;
    const after = (await readRipplesNow(tx)).rows;
    const pages = strayed(before.rows, after);
    if (pages.size === 0) return;
    for (const timelineId of pages.keys()) {
        const start = await closesUpTo(tx, timelineId, before.rows, after);
        if (start !== null) await moveRippleTo(tx, timelineId, start);
    }
    for (const { timelineId, page } of (await readRipplesNow(tx)).rows) {
        const was = pages.get(timelineId);
        if (was && page && apart(was, page)) refuseStrayed(before, was, page);
    }
};
