import { createResolver, type XY } from "@openmarch/core";
import { eq, inArray } from "drizzle-orm";
import { schema } from "@/global/database/db";
import { firstCount } from "@/timeline/moveRipple";
import { SHOW_START_BEAT } from "@/timeline/timeMap";
import { readTimelineTables } from "@/timeline/timelineRows";
import type { DbTransaction } from "./types";
import { readRippleMove, rippleMovesInTransaction } from "./moveRipple";
import { readRipplePages, rippleRowsOf } from "./ripplePages";
import { TimelineWriteError } from "./timelineErrors";
import type { BeatRange } from "./timelineMembership";
import type { MemberRow } from "./timelineMemberRows";
import {
    samePosition,
    type TimelineEditTarget,
    type TimelineMarcherMove,
} from "./timelineMoves";

/**
 * Performers who trade spots trade their places in the ripple that leaves from there (UI-29): a
 * ripple's order is said by the line ("from the left"), so it stays with the spots and not with
 * the names. Swap marchers, a flip, and any other edit that leaves the same spots taken by other
 * people come through here; one sent to a new spot keeps the counts they had.
 */

interface Leaving {
    readonly row: MemberRow;
    readonly page: BeatRange;
}

/** The count positions written at `target` are at */
const beatOf = async (
    tx: DbTransaction,
    target: TimelineEditTarget,
): Promise<number | null> => {
    if (target.kind === "home") return SHOW_START_BEAT;
    if (target.kind === "point") return target.beat;
    if (target.kind === "range") return target.end;
    const page = (await readRipplePages(tx)).get(target.timelineId);
    if (page) return page.end;
    const T = schema.timelines;
    const own = await tx
        .select({ end: T.end_beat })
        .from(T)
        .where(eq(T.id, target.timelineId))
        .get();
    return own?.end ?? null;
};

/**
 * The ripple each of `marcherIds` leaves in from where they stand at `beat`: their next move, with
 * nothing of theirs before it
 */
const leavingFrom = async (
    tx: DbTransaction,
    beat: number,
    marcherIds: readonly number[],
): Promise<Map<number, Leaving>> => {
    const out = new Map<number, Leaving>();
    for (const { row, page } of await rippleRowsOf(tx, marcherIds)) {
        const id = row.assignment.marcher_id;
        const best = out.get(id);
        if (firstCount(page) >= beat && (!best || page.start < best.page.start))
            out.set(id, { row, page });
    }
    if (out.size === 0) return out;
    const A = schema.timeline_assignments;
    const rows = await tx
        .select({
            id: A.id,
            marcherId: A.marcher_id,
            start: A.start_beat,
            end: A.end_beat,
        })
        .from(A)
        .where(inArray(A.marcher_id, [...out.keys()]))
        .all();
    for (const r of rows) {
        const own = out.get(r.marcherId)?.row.assignment;
        if (own && r.id !== own.id && r.end > beat && r.start < own.start_beat)
            out.delete(r.marcherId);
    }
    return out;
};

/** Where each of `marcherIds` stands at `beat`, as the edit has the show now */
const spotsAt = async (
    tx: DbTransaction,
    beat: number,
    marcherIds: readonly number[],
): Promise<Map<number, XY>> => {
    const resolver = createResolver((await readTimelineTables(tx)).snapshot);
    return new Map(
        marcherIds.map((id) => [id, resolver.positionAt(id, beat)] as const),
    );
};

/**
 * Whose spot each performer takes, of those who trade among themselves: every spot left is taken
 * again, by someone of the same ripple. The rest aren't in it.
 */
export const spotTrades = (
    before: ReadonlyMap<number, XY>,
    after: ReadonlyMap<number, XY>,
    together: (a: number, b: number) => boolean,
): Map<number, number> => {
    const takes = new Map<number, number>();
    const taken = new Set<number>();
    for (const [id, spot] of after) {
        const from = before.get(id);
        if (!from || samePosition(from, spot)) continue;
        for (const [other, was] of before) {
            if (other === id || taken.has(other)) continue;
            if (!samePosition(was, spot) || !together(id, other)) continue;
            takes.set(id, other);
            taken.add(other);
            break;
        }
    }
    // Only full rounds: each spot given up has a taker, and each taker gave one up
    const out = new Map<number, number>();
    for (const first of takes.keys()) {
        const round = [first];
        let next = takes.get(first);
        while (
            next !== undefined &&
            next !== first &&
            round.length <= takes.size
        ) {
            round.push(next);
            next = takes.get(next);
        }
        if (next === first) for (const id of round) out.set(id, takes.get(id)!);
    }
    return out;
};

/** Gives those who traded each other's counts in the ripple they leave in */
const tradeCounts = async (
    tx: DbTransaction,
    timelineId: number,
    box: BeatRange,
    trades: ReadonlyMap<number, number>,
) => {
    const ripple = await readRippleMove(tx, timelineId);
    if (!ripple) return;
    const windows = new Map(ripple.windows);
    let changed = false;
    for (const [id, whose] of trades) {
        const now = ripple.windows.get(id);
        const then = ripple.windows.get(whose);
        if (!now || !then) return;
        if (now.start === then.start && now.end === then.end) continue;
        windows.set(id, then);
        changed = true;
    }
    if (!changed) return;
    try {
        await tx.transaction((own) =>
            rippleMovesInTransaction({ tx: own, box, windows }),
        );
    } catch (e) {
        // The spots are what was asked for. Where the ripple can't follow (someone would miss
        // their next move, or now stands where they were going), everyone keeps their counts
        if (!(e instanceof TimelineWriteError)) throw e;
    }
};

/**
 * Runs `write`, the edit that sends `moves` somewhere at `target`, then has those it made trade
 * spots trade places in the ripple they leave in too. Never refuses the edit.
 */
export const keepingRippleOrder = async <R>(
    tx: DbTransaction,
    target: TimelineEditTarget,
    moves: readonly TimelineMarcherMove[],
    write: () => Promise<R>,
): Promise<R> => {
    const ids = [...new Set(moves.map((m) => m.marcherId))];
    if (ids.length < 2) return await write();
    const beat = await beatOf(tx, target);
    if (beat === null) return await write();
    const leaving = await leavingFrom(tx, beat, ids);
    if (leaving.size < 2) return await write();

    const before = await spotsAt(tx, beat, [...leaving.keys()]);
    const together = (a: number, b: number) =>
        leaving.get(a)!.row.timeline.id === leaving.get(b)!.row.timeline.id;
    const asked = spotTrades(
        before,
        new Map(
            moves
                .filter((m) => leaving.has(m.marcherId))
                .map((m) => [m.marcherId, [m.x, m.y] as XY]),
        ),
        together,
    );
    const result = await write();
    if (asked.size === 0) return result;

    // Someone locked or skipped didn't go, so those they'd have traded with didn't trade
    const traders = [...asked.keys()];
    const trades = spotTrades(
        new Map(traders.map((id) => [id, before.get(id)!])),
        await spotsAt(tx, beat, traders),
        together,
    );
    const still = await leavingFrom(tx, beat, traders);
    const byRipple = new Map<number, Map<number, number>>();
    for (const [id, whose] of trades) {
        const timelineId = still.get(id)?.row.timeline.id;
        if (timelineId === undefined) continue;
        const own = byRipple.get(timelineId) ?? new Map<number, number>();
        byRipple.set(timelineId, own.set(id, whose));
    }
    for (const [timelineId, own] of byRipple) {
        const { page } = still.get([...own.keys()][0]!)!;
        await tradeCounts(tx, timelineId, page, own);
    }
    return result;
};
