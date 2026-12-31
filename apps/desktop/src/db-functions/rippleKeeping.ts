import { eq, isNotNull } from "drizzle-orm";
import { schema } from "@/global/database/db";
import { isWholeTiming, ownWalk } from "@/timeline/timelineRows";
import { text } from "@/timeline/timelineText";
import type { DbTransaction } from "./types";
import { refuse } from "./timelineErrors";
import { lockedItemMarcherIdsInTransaction } from "./lockedItems";
import { readMissedArrivals, readRipplePages } from "./ripplePages";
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

/** The row each ripple row was before, with its counts as they were; none for one that changed */
const rowsAsTheyWere = (
    before: readonly KeptRow[],
    after: readonly KeptRow[],
): Map<KeptRow, KeptRow> => {
    const byId = new Map(before.map((r) => [r.id, r]));
    const still = new Set(after.map((r) => r.id));
    // A split writes its rows anew, under other ids
    const gone = new Map(
        before
            .filter((r) => !still.has(r.id))
            .map((r) => [`${r.marcherId}:${r.start}:${r.end}`, r]),
    );
    const out = new Map<KeptRow, KeptRow>();
    for (const row of after) {
        const was =
            byId.get(row.id) ??
            gone.get(`${row.marcherId}:${row.start}:${row.end}`);
        if (
            was &&
            was.marcherId === row.marcherId &&
            was.start === row.start &&
            was.end === row.end
        )
            out.set(row, was);
    }
    return out;
};

const apart = (a: BeatRange, b: BeatRange) =>
    a.end <= b.start || b.end <= a.start;

/** A ripple's page before an edit, and the one it is read as on after it; `null` past the last */
interface Strayed {
    readonly was: BeatRange;
    readonly now: BeatRange | null;
}

/**
 * The ripples now on another page, or on none, though a row of theirs has the counts it had. A page
 * that grew, shrank or was cut in two is the same page: only one that shares no count with it is
 * another. One that was moved is on the page it was moved to, but not past the last. A ripple whose
 * page has gone may be on none.
 */
const strayed = (
    before: RipplesNow,
    after: RipplesNow,
): Map<number, Strayed> => {
    const out = new Map<number, Strayed>();
    const pageBefore = new Map(before.rows.map((r) => [r.timelineId, r.page]));
    const unchanged = rowsAsTheyWere(before.rows, after.rows);
    for (const row of after.rows) {
        const was =
            unchanged.get(row)?.page ??
            (row.page ? undefined : pageBefore.get(row.timelineId));
        if (!was) continue;
        if (
            row.page
                ? apart(was, row.page)
                : after.boxes.some((b) => !apart(was, b))
        )
            out.set(row.timelineId, { was, now: row.page ?? null });
    }
    return out;
};

/**
 * Has ripple `timelineId` leave when its first ones did, now that they were taken out of it: counts
 * nobody leaves on are no part of a ripple. Not when it isn't for lack of them that it strayed; when
 * they still leave on their counts, split off, as a split moves nobody; when someone left in it is
 * locked; or when it would then run into the ripple before, and leave them off their spots.
 */
const closeUp = async (
    tx: DbTransaction,
    timelineId: number,
    before: readonly KeptRow[],
    after: readonly KeptRow[],
): Promise<boolean> => {
    const left = after.filter((r) => r.timelineId === timelineId);
    const now = Math.min(...left.map((r) => r.start));
    const first = before.filter(
        (r) => r.timelineId === timelineId && r.start < now,
    );
    // One may leave on that count in the ripple before too
    const others = new Set(
        before.flatMap((r) => (r.timelineId === timelineId ? [] : [r.id])),
    );
    const stillGoes = (f: KeptRow) =>
        left.some((r) => r.marcherId === f.marcherId) ||
        after.some(
            (r) =>
                r.marcherId === f.marcherId &&
                r.start === f.start &&
                !others.has(r.id),
        );
    if (first.length === 0 || first.some(stillGoes)) return false;
    const ids = left.map((r) => r.marcherId);
    if ((await lockedItemMarcherIdsInTransaction(tx, ids)).size > 0)
        return false;
    // Here, as it imports history.ts, which imports this
    const { moveRippleTo } = await import("./moveRipple");
    const already = await readMissedArrivals(tx, ids);
    await moveRippleTo(tx, timelineId, Math.min(...first.map((r) => r.start)));
    return (await readMissedArrivals(tx, ids)).every((id) =>
        already.includes(id),
    );
};

/** Names the pages as they are on screen: the edit, which is undone, may have renumbered them */
const refuseStrayed = (before: RipplesNow, { was, now }: Strayed): never => {
    const nameAt = (flag: number) =>
        before.boxes.find((b) => b.end >= flag)?.name ?? "";
    const page = nameAt(was.end);
    refuse(
        now
            ? text.t("timeline.refusals.moveRipple.restOtherPage", {
                  page,
                  other: nameAt(now.end),
              })
            : text.t("timeline.refusals.moveRipple.restPastEnd", { page }),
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
    const after = await readRipplesNow(tx);
    for (const [timelineId, stray] of strayed(before, after)) {
        const closed = await closeUp(tx, timelineId, before.rows, after.rows);
        const page = closed && (await readRipplePages(tx)).get(timelineId);
        if (!page || apart(stray.was, page)) refuseStrayed(before, stray);
    }
};
