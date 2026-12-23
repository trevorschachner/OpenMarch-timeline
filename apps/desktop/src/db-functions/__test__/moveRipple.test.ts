import { afterEach, beforeAll, describe, expect } from "vitest";
import { asc, eq, getTableName, sql } from "drizzle-orm";
import tolgee from "@/global/singletons/Tolgee";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import { convertPagesToTimeline } from "@/test/convertPages";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import { refusalText } from "@/test/refusalText";
import type Page from "@/global/classes/Page";
import { readShowTiming } from "@/timeline/showTiming";
import { pageEndBeat } from "@/timeline/timelineCanvas";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import {
    readTimelinePageSnapshot,
    sampleTimelinePagePositions,
    taughtPagePositions,
    type TimelinePagePosition,
} from "@/timeline/timelinePagePositions";
import { performRedo, performUndo } from "../history";
import { readHeldMarkArrivals } from "../timelineHeldArrival";
import {
    readRippleCandidates,
    readRippleMove,
    removeRipple,
    rippleMoves,
    type RippleMoveArgs,
} from "../moveRipple";
import { moveMarchersInTarget } from "../timelineMoves";
import { resizeTimeline, readTimelineResizeLimits } from "../timelineResize";
import { shiftTimeline } from "../timelineCommands";
import { splitTimelineAtBeat } from "../timelineSplitAtBeat";
import { mergeMoves, splitMarchersIntoNewMove } from "../timelineSplitMoves";
import { drawRoute } from "../timelineRoutes";
import type { BeatRange } from "../timelineMembership";

// Refusals are translated: load English so they read as written
beforeAll(async () => {
    await tolgee.run();
});

keepFixturesInPageMode("its tests convert the show themselves");

afterEach(() => stopTimelineResolver());

/**
 * Ripples (docs/timeline/ui.md UI-29) on a converted `marchersAndPages` show, whose performers all
 * share each page's move.
 */

const TABLES = [
    schema.timelines,
    schema.timeline_transitions,
    schema.timeline_assignments,
    schema.timeline_slot_destinations,
];

const snapshot = async (db: DbConnection) => {
    const out: Record<string, unknown[]> = {};
    for (const table of TABLES)
        out[getTableName(table)] = await db.select().from(table).all();
    return out;
};

const violations = (db: DbConnection) =>
    db.all(sql`SELECT code, detail FROM timeline_commit_violations`);

interface Show {
    pages: Page[];
    box: (i: number) => BeatRange;
    at: (marcherId: number, beat: number) => [number, number];
}

const setUp = async (db: DbConnection): Promise<Show> => {
    await convertPagesToTimeline(db);
    await startTimelineResolver(db);
    const pages = [...(await readShowTiming(db)).pages].sort(
        (a, b) => a.order - b.order,
    );
    return {
        pages,
        box: (i) => ({
            start: pageEndBeat(pages[i - 1]!),
            end: pageEndBeat(pages[i]!),
        }),
        at: (id, beat) =>
            useTimelineResolverStore.getState().resolver!.positionAt(id, beat),
    };
};

/** Sends performers somewhere on page `i`, so everyone has a real move there */
const sendTo = async (
    db: DbConnection,
    show: Show,
    i: number,
    ids: readonly number[],
    to: (k: number) => [number, number],
) => {
    await moveMarchersInTarget({
        db,
        target: { kind: "range", ...show.box(i) },
        moves: ids.map((marcherId, k) => ({
            marcherId,
            x: to(k)[0],
            y: to(k)[1],
        })),
    });
    await timelineResolverSettled();
};

const rowsOf = async (db: DbConnection, timelineId: number) =>
    await db
        .select({
            marcher: schema.timeline_assignments.marcher_id,
            start: schema.timeline_assignments.start_beat,
            end: schema.timeline_assignments.end_beat,
            layer: schema.timeline_assignments.layer,
        })
        .from(schema.timeline_assignments)
        .innerJoin(
            schema.timeline_transitions,
            eq(
                schema.timeline_transitions.id,
                schema.timeline_assignments.transition_id,
            ),
        )
        .where(eq(schema.timeline_transitions.timeline_id, timelineId))
        .orderBy(asc(schema.timeline_assignments.start_beat))
        .all();

const ripple = async (db: DbConnection, args: RippleMoveArgs) => {
    const result = await rippleMoves({ db, ...args });
    await timelineResolverSettled();
    expect(await violations(db)).toEqual([]);
    return result;
};

const refused = async (
    db: DbConnection,
    write: () => Promise<unknown>,
    message: RegExp,
) => {
    const before = await snapshot(db);
    const error = await write().then(
        () => null,
        (e: unknown) => e,
    );
    expect(refusalText(error)).toMatch(message);
    expect(await snapshot(db)).toEqual(before);
};

const close = (a: readonly number[], b: readonly number[]) => {
    expect(a[0]).toBeCloseTo(b[0]!, 6);
    expect(a[1]).toBeCloseTo(b[1]!, 6);
};

const between = (a: readonly number[], b: readonly number[], p: number) => [
    a[0]! + (b[0]! - a[0]!) * p,
    a[1]! + (b[1]! - a[1]!) * p,
];

describeDbTests("rippling a page's moves (UI-29)", (it) => {
    const ids = (m: { expectedMarchers: readonly { id: number }[] }, n = 3) =>
        m.expectedMarchers
            .map((x) => x.id)
            .sort((a, b) => a - b)
            .slice(0, n);

    describe("a new ripple", () => {
        it("sends each one off a count after the last, four counts each, to the page's spots", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchersAndPages) as [number, number, number];
            await sendTo(db, show, 2, [a, b, c], (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            const from = new Map(
                [a, b, c].map((id) => [id, show.at(id, box.start)]),
            );
            const to = new Map(
                [a, b, c].map((id) => [id, show.at(id, box.end)]),
            );
            const others = (await db.select().from(schema.marchers).all())
                .map((m) => m.id)
                .filter((id) => ![a, b, c].includes(id));
            const before = new Map(
                others.map((id) => [id, show.at(id, box.start + 2)]),
            );

            const result = await ripple(db, { box, order: [[b], [a], [c]] });

            const s = box.start;
            expect(
                (await rowsOf(db, result.timelineId)).map((r) => [
                    r.marcher,
                    r.start - s,
                    r.end - s,
                ]),
            ).toEqual([
                [b, 0, 4],
                [a, 1, 5],
                [c, 2, 6],
            ]);
            expect(result.ripple).toMatchObject({
                order: [[b], [a], [c]],
                gap: 1,
                counts: 4,
            });
            for (const [id, leave] of [
                [b, 0],
                [a, 1],
                [c, 2],
            ] as const) {
                close(show.at(id, s + leave), from.get(id)!);
                close(
                    show.at(id, s + leave + 2),
                    between(from.get(id)!, to.get(id)!, 0.5),
                );
                close(show.at(id, s + leave + 4), to.get(id)!);
                close(show.at(id, box.end), to.get(id)!);
            }
            // Nobody else's walk changes
            for (const id of others) close(show.at(id, s + 2), before.get(id)!);
        });

        it("is one undo step, and redoes the same", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b] = ids(marchersAndPages, 2) as [number, number];
            await sendTo(db, show, 2, [a, b], (k) => [100 + k * 40, 300]);
            const before = await snapshot(db);
            await ripple(db, { box: show.box(2), order: [[a], [b]] });
            const after = await snapshot(db);
            expect((await performUndo(db)).success).toBe(true);
            expect(await snapshot(db)).toEqual(before);
            expect((await performRedo(db)).success).toBe(true);
            expect(await snapshot(db)).toEqual(after);
        });

        it("marks the file, so an older build doesn't stop them partway", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b] = ids(marchersAndPages, 2) as [number, number];
            await sendTo(db, show, 2, [a, b], (k) => [100 + k * 40, 300]);
            await ripple(db, { box: show.box(2), order: [[a], [b]] });
            const [row] = (await db.all(
                sql`PRAGMA user_version`,
            )) as unknown as Record<string, number>[];
            expect(Object.values(row!)[0]).toBe(27);
        });

        it("sends performers of one step together", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchersAndPages) as [number, number, number];
            await sendTo(db, show, 2, [a, b, c], (k) => [100 + k * 40, 300]);
            const { timelineId } = await ripple(db, {
                box: show.box(2),
                order: [[a, c], [b]],
            });
            const rows = await rowsOf(db, timelineId);
            expect(rows.map((r) => r.start - rows[0]!.start)).toEqual([
                0, 0, 1,
            ]);
        });
    });

    describe("rippling again", () => {
        it("turns it round in the same move, keeping its counts", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchersAndPages) as [number, number, number];
            await sendTo(db, show, 2, [a, b, c], (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            const first = await ripple(db, {
                box,
                order: [[a], [b], [c]],
                timing: { start: box.start + 1, gap: 1, counts: 3 },
            });
            const again = await ripple(db, { box, order: [[c], [b], [a]] });
            expect(again.timelineId).toBe(first.timelineId);
            expect(again.ripple).toMatchObject({
                order: [[c], [b], [a]],
                start: box.start + 1,
                gap: 1,
                counts: 3,
            });
        });

        it("takes in performers from another ripple and the page, in one move", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const all = ids(marchersAndPages, 4);
            const [a, b, c] = all as [number, number, number];
            await sendTo(db, show, 2, all, (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            const to = all.map((id) => show.at(id, box.end));
            const count = async () =>
                (await db.select().from(schema.timelines).all()).length;
            await ripple(db, { box, order: [[a], [b]] });
            const moves = await count();
            await ripple(db, { box, order: [[c], [b], [a]] });
            expect(await count()).toBe(moves);
            all.forEach((id, k) => close(show.at(id, box.end), to[k]!));
        });
    });

    describe("taking a ripple out", () => {
        it("puts everyone back in the page's move, leaving and arriving with it", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchersAndPages) as [number, number, number];
            await sendTo(db, show, 2, [a, b, c], (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            const mid = box.start + (box.end - box.start) / 2;
            const before = [a, b, c].map((id) => [
                show.at(id, mid),
                show.at(id, box.end),
            ]);
            const timelines = await db.select().from(schema.timelines).all();
            const { timelineId } = await ripple(db, {
                box,
                order: [[a], [b], [c]],
                // Past the flag, so it is above the next page's move
                timing: { start: box.start + 1, gap: 4, counts: 12 },
            });

            const { marcherIds } = await removeRipple({ db, timelineId });
            await timelineResolverSettled();

            expect([...marcherIds].sort((x, y) => x - y)).toEqual([a, b, c]);
            expect(await violations(db)).toEqual([]);
            expect(await db.select().from(schema.timelines).all()).toEqual(
                timelines,
            );
            [a, b, c].forEach((id, i) => {
                close(show.at(id, mid), before[i]![0]!);
                close(show.at(id, box.end), before[i]![1]!);
            });
            const candidates = await readRippleCandidates(db, box);
            expect(candidates.get(a)).toMatchObject({
                ...box,
                rippled: false,
            });
        });

        it("refuses a move that is no ripple", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b] = ids(marchersAndPages, 2) as [number, number];
            await sendTo(db, show, 2, [a, b], (k) => [100 + k * 40, 300]);
            const page = (await readRippleCandidates(db, show.box(2))).get(a)!;
            await refused(
                db,
                () => removeRipple({ db, timelineId: page.timelineId }),
                /is not a ripple/,
            );
        });
    });

    describe("past the page", () => {
        it("lets a performer finish after the flag, then catch up with the next page", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchersAndPages) as [number, number, number];
            await sendTo(db, show, 2, [a, b, c], (k) => [100 + k * 40, 300]);
            await sendTo(db, show, 3, [a, b, c], (k) => [100 + k * 40, 200]);
            const box = show.box(2);
            const next = show.box(3);
            const dot = show.at(c, box.end);
            const nextDot = show.at(c, next.end);
            // c leaves on the last count but one and arrives two counts into page 3
            const { timelineId } = await ripple(db, {
                box,
                order: [[a], [b], [c]],
                timing: { start: box.end - 4, gap: 1, counts: 4 },
            });
            expect((await rowsOf(db, timelineId))[2]!.end).toBe(box.end + 2);
            close(show.at(c, box.end + 2), dot);
            close(show.at(c, next.end), nextDot);
            // a arrived on the flag, so its next page is untouched
            close(
                show.at(a, next.end),
                nextDot.map((v, i) => (i ? v : 100)),
            );
        });

        it("can start before the page", async ({ db, marchersAndPages }) => {
            const show = await setUp(db);
            const [a, b] = ids(marchersAndPages, 2) as [number, number];
            await sendTo(db, show, 2, [a, b], (k) => [100 + k * 40, 400]);
            await sendTo(db, show, 3, [a, b], (k) => [100 + k * 40, 300]);
            const box = show.box(3);
            const to = show.at(a, box.end);
            await ripple(db, {
                box,
                order: [[a], [b]],
                timing: { start: box.start - 1, gap: 1, counts: 3 },
            });
            close(show.at(a, box.start + 2), to);
            close(show.at(a, box.end), to);
        });

        it("belongs to the page it takes its performers to, however long it runs", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchersAndPages) as [number, number, number];
            await sendTo(db, show, 2, [a, b, c], (k) => [100 + k * 40, 300]);
            await sendTo(db, show, 3, [a, b, c], (k) => [100 + k * 40, 200]);
            const long = (i: number) => ({
                box: show.box(i),
                order: [[a], [b], [c]],
                // More of it is on the next page than on its own
                timing: { start: show.box(i).start + 1, gap: 1, counts: 12 },
            });
            const next = (await readRippleCandidates(db, show.box(3))).get(a)!;
            const { timelineId } = await ripple(db, long(2));

            const page = async (i: number) =>
                (await readRippleCandidates(db, show.box(i))).get(a)!
                    .timelineId;
            expect(await page(2)).toBe(timelineId);
            expect(await page(3)).toBe(next.timelineId);
            const second = await ripple(db, long(3));
            expect(await page(2)).toBe(timelineId);
            expect(await page(3)).toBe(second.timelineId);
        });

        it("overlaps the ripple of the next page, whichever came first", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchersAndPages) as [number, number, number];
            const all = [a, b, c];
            await sendTo(db, show, 2, all, (k) => [100 + k * 40, 300]);
            await sendTo(db, show, 3, all, (k) => [100 + k * 40, 200]);
            const late = show.box(2);
            const next = show.box(3);
            const dots = all.map((id) => show.at(id, late.end));
            const ends = all.map((id) => show.at(id, next.end));
            const args: RippleMoveArgs[] = [
                {
                    box: late,
                    order: [[a], [b], [c]],
                    timing: { start: late.end - 4, gap: 1, counts: 4 },
                },
                {
                    box: next,
                    order: [[a], [b], [c]],
                    timing: { start: next.start, gap: 1, counts: 4 },
                },
            ];
            for (const order of [args, [...args].reverse()]) {
                for (const one of order) await ripple(db, one);
                all.forEach((id, k) => {
                    close(show.at(id, late.end + k), dots[k]!);
                    close(show.at(id, next.end), ends[k]!);
                });
                for (let i = 0; i < order.length; i++) await performUndo(db);
                await timelineResolverSettled();
            }
        });
    });

    describe("refuses, writing nothing", () => {
        it("performers who stand still on the page", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b] = ids(marchersAndPages, 2) as [number, number];
            const box = show.box(2);
            const here = show.at(b, box.start);
            await sendTo(db, show, 2, [a], () => [100, 300]);
            await sendTo(db, show, 2, [b], () => here);
            expect((await readRippleCandidates(db, box)).get(a)?.blocked).toBe(
                null,
            );
            await refused(
                db,
                () => rippleMoves({ db, box, order: [[a], [b]] }),
                /doesn't move on this page/,
            );
        });

        it("nobody, and a start before the show", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a] = ids(marchersAndPages, 1) as [number];
            await sendTo(db, show, 1, [a], () => [100, 300]);
            await refused(
                db,
                () => rippleMoves({ db, box: show.box(1), order: [] }),
                /Swipe across/,
            );
            await refused(
                db,
                () =>
                    rippleMoves({
                        db,
                        box: show.box(1),
                        order: [[a]],
                        timing: { start: 0, gap: 1, counts: 4 },
                    }),
                /before the show/,
            );
        });
    });

    describe("other edits keep the counts", () => {
        const rippled = async (
            db: DbConnection,
            marchers: { expectedMarchers: readonly { id: number }[] },
        ) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchers) as [number, number, number];
            await sendTo(db, show, 2, [a, b, c], (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            const { timelineId } = await ripple(db, {
                box,
                order: [[a], [b], [c]],
                timing: { start: box.start, gap: 1, counts: 3 },
            });
            return { show, box, timelineId, a, b, c };
        };

        for (const kind of ["range", "point"] as const)
            it(`dragging a dot at the flag moves where the ripple takes it (${kind})`, async ({
                db,
                marchersAndPages,
            }) => {
                const { box, show, timelineId, a } = await rippled(
                    db,
                    marchersAndPages,
                );
                const rows = await rowsOf(db, timelineId);
                await moveMarchersInTarget({
                    db,
                    target:
                        kind === "range"
                            ? { kind, ...box }
                            : { kind, beat: box.end, box },
                    moves: [{ marcherId: a, x: 140, y: 340 }],
                });
                await timelineResolverSettled();
                expect(await rowsOf(db, timelineId)).toEqual(rows);
                close(show.at(a, box.start + 3), [140, 340]);
                close(show.at(a, box.end), [140, 340]);
            });

        it("dragging its end gives everyone longer; its start, sooner", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, timelineId } = await rippled(db, marchersAndPages);
            const s = box.start;
            const spans = async () =>
                (await rowsOf(db, timelineId)).map((r) => [
                    r.start - s,
                    r.end - s,
                ]);
            await resizeTimeline({ db, timelineId, start: s, end: s + 6 });
            expect(await spans()).toEqual([
                [0, 4],
                [1, 5],
                [2, 6],
            ]);
            await resizeTimeline({ db, timelineId, start: s + 1, end: s + 6 });
            expect(await spans()).toEqual([
                [1, 4],
                [2, 5],
                [3, 6],
            ]);
            // One count each is the least
            const limits = (await readTimelineResizeLimits(db, timelineId))!;
            expect(limits.endEdge.min).toMatchObject({
                beat: s + 4,
                stop: { kind: "minimum" },
            });
            expect(limits.startEdge.max.beat).toBe(s + 3);
        });

        it("dragging it moves everyone, over the next page too", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, timelineId, c } = await rippled(
                db,
                marchersAndPages,
            );
            const dot = show.at(c, box.end);
            const delta = box.end - box.start - 3;
            await shiftTimeline({ db, timelineId, delta });
            await timelineResolverSettled();
            expect(await violations(db)).toEqual([]);
            const rows = await rowsOf(db, timelineId);
            expect(rows.map((r) => r.end - box.end)).toEqual([0, 1, 2]);
            close(show.at(c, box.end + 2), dot);
        });

        it("splitting it by marcher, or at a count, changes nobody's walk", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, timelineId, a, b, c } = await rippled(
                db,
                marchersAndPages,
            );
            const walk = () =>
                [a, b, c].flatMap((id) =>
                    Array.from({ length: 13 }, (_, i) =>
                        show.at(id, box.start + i / 2),
                    ),
                );
            const before = walk();
            const split = await splitMarchersIntoNewMove({
                db,
                timelineId,
                marcherIds: [b],
            });
            await timelineResolverSettled();
            walk().forEach((p, i) => close(p, before[i]!));
            expect(await readRippleMove(db, split.timeline.id)).not.toBeNull();
            for (const beat of [1, 2, 3, 4]) {
                await splitTimelineAtBeat({
                    db,
                    timelineId,
                    beat: box.start + beat,
                });
                await timelineResolverSettled();
                walk().forEach((p, i) => close(p, before[i]!));
                await performUndo(db);
                await timelineResolverSettled();
            }
        });

        it("merging it back into the page's move keeps the ripple's order", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, timelineId, a, b, c } = await rippled(
                db,
                marchersAndPages,
            );
            const page = (
                await db
                    .select()
                    .from(schema.timelines)
                    .where(
                        sql`${schema.timelines.start_beat} = ${box.start} AND ${schema.timelines.end_beat} = ${box.end}`,
                    )
                    .orderBy(asc(schema.timelines.id))
                    .all()
            )[0]!;
            await mergeMoves({ db, sourceId: timelineId, targetId: page.id });
            expect(await violations(db)).toEqual([]);
            const rows = (await rowsOf(db, page.id)).filter((r) =>
                [a, b, c].includes(r.marcher),
            );
            const starts = [a, b, c].map(
                (id) => rows.find((r) => r.marcher === id)!.start - box.start,
            );
            expect(starts).toEqual([0, 1, 2]);
        });

        it("a drawn path is walked in the performer's own counts", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, timelineId, b } = await rippled(
                db,
                marchersAndPages,
            );
            const from = show.at(b, box.start);
            const to = show.at(b, box.end);
            await drawRoute({
                db,
                timelineId,
                marcherId: b,
                points: [{ at: [from[0], to[1]] }],
            });
            await timelineResolverSettled();
            close(show.at(b, box.start + 1), from);
            close(show.at(b, box.start + 4), to);
        });
    });

    describe("what they are taught", () => {
        const dots = async (db: DbConnection) => {
            const snap = await readTimelinePageSnapshot(db);
            const flags = await sampleTimelinePagePositions(snap);
            const pick = (rows: readonly TimelinePagePosition[]) => {
                const of = new Map(
                    rows.map((r) => [
                        `${r.marcher_id}:${r.page_id}`,
                        [r.x, r.y] as const,
                    ]),
                );
                return (id: number, page: Page) => of.get(`${id}:${page.id}`)!;
            };
            return {
                atFlag: pick(flags),
                taught: pick(taughtPagePositions(flags, snap)),
            };
        };

        it("one still walking at the flag learns the spot it is going to", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b] = ids(marchersAndPages, 2) as [number, number];
            await sendTo(db, show, 2, [a, b], (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            const length = box.end - box.start;
            const to = show.at(b, box.end);
            const spots = await dots(db);
            // The second one leaves two counts before the flag and arrives two after it
            await ripple(db, {
                box,
                order: [[a], [b]],
                timing: { start: box.start, gap: length - 2, counts: 4 },
            });
            const page = show.pages[2]!;
            const after = await dots(db);
            close(after.taught(b, page), to);
            close(after.atFlag(b, page), show.at(b, box.end));
            expect(after.atFlag(b, page)).not.toEqual(after.taught(b, page));
            // Everything else is taught as before
            close(after.taught(a, page), spots.taught(a, page));
            close(
                after.taught(b, show.pages[1]!),
                spots.taught(b, show.pages[1]!),
            );
        });

        it("one that has already left for the next page learns the spot it left", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b] = ids(marchersAndPages, 2) as [number, number];
            await sendTo(db, show, 2, [a, b], (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            await ripple(db, {
                box,
                order: [[a], [b]],
                timing: { start: box.start - 2, gap: 2, counts: 5 },
            });
            // It cut its way there short, so that is the furthest it got
            const from = show.at(a, box.start - 2);
            const { taught, atFlag } = await dots(db);
            const before = show.pages[1]!;
            close(taught(a, before), from);
            expect(atFlag(a, before)).not.toEqual(taught(a, before));
        });

        it("a hold after an early arrival grows out of it", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b] = ids(marchersAndPages, 2) as [number, number];
            await sendTo(db, show, 2, [a, b], (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            const { timelineId } = await ripple(db, {
                box,
                order: [[a], [b]],
            });
            const [row] = await rowsOf(db, timelineId);
            await db.insert(schema.timeline_held_marks).values({
                marcher_id: a,
                start_beat: row!.end,
                end_beat: box.end,
            });
            const [mark] = await readHeldMarkArrivals(db);
            expect(mark).toMatchObject({ marcherId: a, start: row!.end });
            expect(mark!.arrivalId).not.toBeNull();
        });
    });
});
