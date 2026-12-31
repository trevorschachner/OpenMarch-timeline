import { afterEach, beforeAll, describe, expect } from "vitest";
import { asc, eq, getTableName, isNotNull, sql } from "drizzle-orm";
import tolgee from "@/global/singletons/Tolgee";
import { fromOpenMarchSchemaFile, toOpenMarchFile } from "@openmarch/schema";
import { TICKS_PER_BEAT } from "@openmarch/core";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import { toOpenMarchSchema } from "@/components/mobile/utilities/dots-to-om";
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
import { performRedo, performUndo, transactionWithHistory } from "../history";
import { splitMovesAtBeatInTransaction } from "../timelinePointMoves";
import { readHeldMarkArrivals } from "../timelineHeldArrival";
import {
    readRippleBox,
    readRippleCandidates,
    readRippleMove,
    removeRipple,
    rippleMoves,
    type RippleMoveArgs,
} from "../moveRipple";
import { moveMarchersInTarget } from "../timelineMoves";
import { resizeTimeline, readTimelineResizeLimits } from "../timelineResize";
import { deleteTimelineAndCompare, shiftTimeline } from "../timelineCommands";
import { splitTimelineAtBeat } from "../timelineSplitAtBeat";
import { mergeMoves, splitMarchersIntoNewMove } from "../timelineSplitMoves";
import { deleteMarchers } from "../marcher";
import { addPageFlag, deletePageFlags, movePageFlag } from "../pageFlags";
import { createBeats } from "../beat";
import { setLocked } from "../lockedItems";
import { readBasicRows } from "../basicRows";
import { lockedMarchersByPage } from "@/timeline/basicSimple";
import { deletePagesWithMoves } from "../pageDelete";
import { isPageTimeline } from "@/timeline/timelineViewModel";
import { readStoredTimelineMemberships } from "@/timeline/useTimelineSelectionHost";
import { drawRoute } from "../timelineRoutes";
import { setExactPath } from "../timelineExactPaths";
import { drawGroupRoute } from "../timelineGroupRoutes";
import { followTrail } from "../timelineTrails";
import { editPathPoints, redrawPath } from "../timelinePathEdits";
import {
    findGroupDrawTarget,
    findGroupTarget,
    findPathTarget,
    refitNeeded,
} from "@/pathways/pathTarget";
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

/** An edit that would leave page 2's ripple to be read as page 3's */
const NEXT_PAGES = /would make page 2's ripple part of page 3/;

/** The show's ripple rows, with the timeline each is in */
const rippleRows = async (db: DbConnection) =>
    await db
        .select({ timelineId: schema.timeline_transitions.timeline_id })
        .from(schema.timeline_assignments)
        .innerJoin(
            schema.timeline_transitions,
            eq(
                schema.timeline_transitions.id,
                schema.timeline_assignments.transition_id,
            ),
        )
        .where(isNotNull(schema.timeline_assignments.path_timing))
        .all();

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

    describe("partway through a count", () => {
        /** Three performers rippling on page 2, `gap` apart, three counts each */
        const apart = async (
            db: DbConnection,
            marchers: { expectedMarchers: readonly { id: number }[] },
            gap: number,
        ) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchers) as [number, number, number];
            await sendTo(db, show, 2, [a, b, c], (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            const from = [a, b, c].map((id) => show.at(id, box.start));
            const to = [a, b, c].map((id) => show.at(id, box.end));
            const { timelineId } = await ripple(db, {
                box,
                order: [[a], [b], [c]],
                timing: { start: box.start, gap, counts: 3 },
            });
            return { show, box, timelineId, a, b, c, from, to };
        };

        for (const [gap, name] of [
            [0.5, "on the ands"],
            [1 / 3, "in thirds"],
            [1 / 16, "very quickly"],
        ] as const)
            it(`leaves and arrives ${name}, and reads back the same`, async ({
                db,
                marchersAndPages,
            }) => {
                const { show, box, timelineId, a, b, c, from, to } =
                    await apart(db, marchersAndPages, gap);
                for (const [i, id] of [a, b, c].entries()) {
                    const leave = box.start + i * gap;
                    close(show.at(id, leave), from[i]!);
                    close(
                        show.at(id, leave + 1.5),
                        between(from[i]!, to[i]!, 0.5),
                    );
                    close(show.at(id, leave + 3), to[i]!);
                }
                const read = (await readRippleMove(db, timelineId))!;
                expect(read.gap).toBeCloseTo(gap, 9);
                expect(read).toMatchObject({
                    order: [[a], [b], [c]],
                    counts: 3,
                });
                expect(read.end - read.start).toBeCloseTo(3 + 2 * gap, 2);
                const candidate = (await readRippleCandidates(db, box)).get(b)!;
                expect(candidate.start).toBeCloseTo(box.start + gap, 9);
                // Made the same again there is nothing to undo
                const before = await snapshot(db);
                await ripple(db, {
                    box,
                    order: [[a], [b], [c]],
                    timing: { start: box.start, gap, counts: 3 },
                });
                expect(await snapshot(db)).toEqual(before);
            });

        it("walks the same after the show is opened again", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, a, b, c } = await apart(
                db,
                marchersAndPages,
                0.5,
            );
            const walk = () =>
                [a, b, c].flatMap((id) =>
                    Array.from({ length: 21 }, (_, i) =>
                        show.at(id, box.start + i / 4),
                    ),
                );
            const live = walk();
            stopTimelineResolver();
            await startTimelineResolver(db);
            walk().forEach((p, i) => close(p, live[i]!));
        });

        it("split at a count, changes nobody's walk", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, timelineId, a, b, c } = await apart(
                db,
                marchersAndPages,
                0.5,
            );
            const walk = () =>
                [a, b, c].flatMap((id) =>
                    Array.from({ length: 21 }, (_, i) =>
                        show.at(id, box.start + i / 4),
                    ),
                );
            const before = walk();
            for (const beat of [1, 2, 3]) {
                await splitTimelineAtBeat({
                    db,
                    timelineId,
                    beat: box.start + beat,
                });
                await timelineResolverSettled();
                expect(await violations(db)).toEqual([]);
                walk().forEach((p, i) => close(p, before[i]!));
                await performUndo(db);
                await timelineResolverSettled();
            }
        });

        it("keeps the halves as it's dragged, made longer and taken out", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, timelineId, b, to } = await apart(
                db,
                marchersAndPages,
                0.5,
            );
            const s = box.start;
            const windowOfB = async () => {
                const w = (await readRippleMove(db, timelineId))!.windows.get(
                    b,
                )!;
                return [w.start - s, w.end - s];
            };
            await shiftTimeline({ db, timelineId, delta: 1 });
            expect(await windowOfB()).toEqual([1.5, 4.5]);
            await resizeTimeline({ db, timelineId, start: s + 1, end: s + 6 });
            expect(await windowOfB()).toEqual([1.5, 5.5]);
            await removeRipple({ db, timelineId });
            await timelineResolverSettled();
            expect(await violations(db)).toEqual([]);
            close(show.at(b, box.end), to[1]!);
            expect(
                (await db.select().from(schema.timeline_assignments).all())
                    .map((r) => r.path_timing)
                    .filter((t) => t !== null),
            ).toEqual([]);
        });

        it("walks a drawn path from when it leaves, and it can be drawn again", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, timelineId, b, from, to } = await apart(
                db,
                marchersAndPages,
                0.5,
            );
            for (const y of [to[1]![1], from[1]![1]]) {
                await drawRoute({
                    db,
                    timelineId,
                    marcherId: b,
                    points: [{ at: [from[1]![0], y] }],
                });
                await timelineResolverSettled();
                close(show.at(b, box.start + 0.5), from[1]!);
                close(show.at(b, box.start + 3.5), to[1]!);
                expect(
                    await findPathTarget(
                        db,
                        useTimelineResolverStore.getState().resolver!,
                        b,
                        box.end,
                    ),
                ).toMatchObject({
                    start: box.start + 0.5,
                    end: box.start + 3.5,
                });
            }
        });

        it("plays an exact path in its own ticks, and the .om file has it as stored", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, timelineId, b, from, to } = await apart(
                db,
                marchersAndPages,
                0.5,
            );
            // Halfway there after one of its three counts
            const keys = [
                { tick: 0, u: 0 },
                { tick: TICKS_PER_BEAT, u: 0.5 },
                { tick: 3 * TICKS_PER_BEAT, u: 1 },
            ];
            await setExactPath({
                db,
                timelineId,
                marcherId: b,
                path: {
                    v: 1,
                    from: from[1]!,
                    shapes: [{ kind: "points", points: [to[1]!] }],
                    keys,
                },
            });
            await timelineResolverSettled();
            close(show.at(b, box.start + 0.5), from[1]!);
            close(show.at(b, box.start + 1.5), between(from[1]!, to[1]!, 0.5));
            close(show.at(b, box.start + 3.5), to[1]!);
            const om = await toOpenMarchSchema(db);
            expect(
                (om.exactPaths ?? [])
                    .filter((e) => e.marcherId === String(b))
                    .find(
                        (e) =>
                            e.startTick === (box.start + 0.5) * TICKS_PER_BEAT,
                    )?.path.keys,
            ).toEqual(keys);
        });

        it("refuses less than a count to move in", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, a } = await apart(db, marchersAndPages, 0.5);
            await refused(
                db,
                () =>
                    rippleMoves({
                        db,
                        box,
                        windows: new Map([
                            [a, { start: box.start, end: box.start + 0.5 }],
                        ]),
                    }),
                /for a count or longer/,
            );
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

    describe("counts set by hand", () => {
        const setGroups = async (db: DbConnection, all: number[]) => {
            const show = await setUp(db);
            const [a, b, c, d] = all as [number, number, number, number];
            await sendTo(db, show, 2, [a, b, c, d], (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            const s = box.start;
            const { timelineId } = await ripple(db, {
                box,
                order: [[a], [b], [c]],
            });
            return { show, box, s, a, b, c, d, timelineId };
        };
        const taught = async (
            db: DbConnection,
            timelineId: number,
            s: number,
        ) =>
            Object.fromEntries(
                (await rowsOf(db, timelineId)).map((r) => [
                    r.marcher,
                    [r.start - s + 1, r.end - s + 1],
                ]),
            );

        it("lets groups leave and arrive together, some joining from the page, in one undo step", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, s, a, b, c, d, timelineId } = await setGroups(
                db,
                ids(marchersAndPages, 4),
            );
            const spots = [a, b, c, d].map((id) => show.at(id, box.end));
            const before = await snapshot(db);
            const result = await ripple(db, {
                box,
                windows: new Map([
                    [a, { start: s, end: s + 6 }],
                    [b, { start: s, end: s + 6 }],
                    [c, { start: s + 2, end: s + 6 }],
                    [d, { start: s + 2, end: s + 7 }],
                ]),
            });
            await timelineResolverSettled();
            expect(result.timelineId).toBe(timelineId);
            expect(await taught(db, timelineId, s)).toEqual({
                [a]: [1, 7],
                [b]: [1, 7],
                [c]: [3, 7],
                [d]: [3, 8],
            });
            expect(await violations(db)).toEqual([]);
            expect(await readRippleMove(db, timelineId)).toMatchObject({
                order: [
                    [a, b],
                    [c, d],
                ],
                gap: 2,
                counts: null,
            });
            [a, b, c, d].forEach((id, i) => {
                close(show.at(id, box.end), spots[i]!);
                close(show.at(id, s + 7), spots[i]!);
            });
            await performUndo(db);
            expect(await snapshot(db)).toEqual(before);
        });

        it("takes some out, and leaves the rest rippling as they were", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, s, a, b, c, timelineId } = await setGroups(
                db,
                ids(marchersAndPages, 4),
            );
            const { marcherIds } = await removeRipple({
                db,
                timelineId,
                only: [b],
            });
            await timelineResolverSettled();
            expect(marcherIds).toEqual([b]);
            expect(await taught(db, timelineId, s)).toEqual({
                [a]: [1, 5],
                [c]: [3, 7],
            });
            const [move] = await db
                .select()
                .from(schema.timelines)
                .where(eq(schema.timelines.id, timelineId));
            expect(move).toMatchObject({ start_beat: s, end_beat: s + 6 });
            const candidates = await readRippleCandidates(db, box);
            expect(candidates.get(b)).toMatchObject({ ...box, rippled: false });
            expect(await violations(db)).toEqual([]);
        });

        it("leaves the others' later moves on the page alone", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, s, a, b, c, timelineId } = await setGroups(
                db,
                ids(marchersAndPages, 4),
            );
            // A goes on somewhere else for the rest of the page, for longer than it rippled
            const later = { start: s + 4, end: box.end };
            await moveMarchersInTarget({
                db,
                target: { kind: "range", ...later },
                moves: [{ marcherId: a, x: 500, y: 500 }],
            });
            await timelineResolverSettled();
            const rows = async () =>
                (await db.select().from(schema.timeline_assignments).all())
                    .filter((r) => r.marcher_id === a)
                    .map((r) => [r.start_beat, r.end_beat, r.path_timing]);
            const before = await rows();
            const now = (await readRippleMove(db, timelineId))!.windows;
            expect(now.get(a)).toEqual({ start: s, end: s + 4 });
            const result = await ripple(db, {
                box,
                windows: new Map([...now, [c, { start: s + 3, end: s + 7 }]]),
            });
            expect(result.timelineId).toBe(timelineId);
            expect(await rows()).toEqual(before);
            expect(await taught(db, timelineId, s)).toEqual({
                [a]: [1, 5],
                [b]: [2, 6],
                [c]: [4, 8],
            });
        });

        it("writes nothing, and says so to nobody, when they have those counts already", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, a, b, c, timelineId } = await setGroups(
                db,
                ids(marchersAndPages, 4),
            );
            const before = await snapshot(db);
            const { windows } = (await readRippleMove(db, timelineId))!;
            for (const args of [
                { box, windows },
                { box, order: [[a], [b], [c]] },
            ])
                expect(await rippleMoves({ db, ...args })).toMatchObject({
                    timelineId,
                    ripple: { gap: 1, counts: 4 },
                });
            expect(await snapshot(db)).toEqual(before);
        });

        it("closes up when the first ones are taken out and the rest would be the next page's", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b] = ids(marchersAndPages) as [number, number];
            await sendTo(db, show, 2, [a, b], (k) => [100 + k * 40, 300]);
            // Nobody moves on the next page yet
            await moveMarchersInTarget({
                db,
                target: { kind: "range", ...show.box(3) },
                moves: [a, b].map((marcherId) => ({ marcherId, x: 0, y: 0 })),
                clearPage: true,
            });
            const box = show.box(2);
            const { timelineId } = await ripple(db, {
                box,
                order: [[a], [b]],
                timing: {
                    start: box.start,
                    gap: box.end - box.start - 1,
                    counts: 3,
                },
            });
            await removeRipple({ db, timelineId, only: [a] });
            await timelineResolverSettled();
            expect(await rowsOf(db, timelineId)).toMatchObject([
                { marcher: b, start: box.start, end: box.start + 3 },
            ]);
            expect(await readRippleBox(db, timelineId)).toEqual(box);
            expect(await violations(db)).toEqual([]);
        });

        it("refuses counts that go backwards, start before the show, or make it another page's", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, s, a, b, c } = await setGroups(
                db,
                ids(marchersAndPages, 4),
            );
            const all = (start: number, end: number) => ({
                db,
                box,
                windows: new Map([a, b, c].map((id) => [id, { start, end }])),
            });
            await refused(
                db,
                () => rippleMoves(all(s + 2, s + 2)),
                /for a count or longer/,
            );
            await refused(db, () => rippleMoves(all(0, 4)), /before the show/);
            await refused(
                db,
                () => rippleMoves(all(box.end + 1, box.end + 3)),
                /be on this page anymore|next move/,
            );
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
                timing: { start: box.start + 1, gap: 4, counts: 6 },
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

        it("puts them back under what runs over the page, as they were", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const three = ids(marchersAndPages);
            await sendTo(db, show, 2, three, (k) => [100 + k * 40, 300]);
            await sendTo(db, show, 3, three, (k) => [200 + k * 40, 200]);
            const box = show.box(2);
            const { timelineId } = await ripple(db, {
                box,
                order: three.map((id) => [id]),
                timing: { start: box.start, gap: 3, counts: 4 },
            });
            expect(
                (await rowsOf(db, timelineId)).some((r) => r.layer > 0),
            ).toBe(true);
            await removeRipple({ db, timelineId });
            const rows = await db
                .select()
                .from(schema.timeline_assignments)
                .where(eq(schema.timeline_assignments.start_beat, box.start))
                .all();
            expect(rows.map((r) => r.layer)).toEqual(rows.map(() => 0));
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

        it("keeps everyone in it, though some leave at the flag or after it", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const four = ids(marchersAndPages, 4);
            await sendTo(db, show, 2, four, (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            const gap = (box.end - box.start) / 2;
            const order = four.map((id) => [id]);
            const { timelineId } = await ripple(db, {
                box,
                order,
                timing: { start: box.start, gap, counts: 2 },
            });
            const there = await readRippleCandidates(db, box);
            expect(four.map((id) => there.get(id)?.timelineId)).toEqual(
                four.map(() => timelineId),
            );
            const next = await readRippleCandidates(db, show.box(3));
            expect(
                [...next.values()].filter((c) => c.timelineId === timelineId),
            ).toEqual([]);
            // So its counts can change
            const again = await ripple(db, {
                box,
                order,
                timing: { start: box.start, gap, counts: 3 },
            });
            expect(again.timelineId).toBe(timelineId);
            expect(again.ripple).toMatchObject({ gap, counts: 3 });
            await removeRipple({ db, timelineId });
            expect(await readRippleMove(db, timelineId)).toBeNull();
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

        it("a locked performer, until it's unlocked", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b] = ids(marchersAndPages, 2) as [number, number];
            const box = show.box(2);
            await sendTo(db, show, 2, [a, b], (i) => [100 + 50 * i, 300]);
            await setLocked({ db, marcherIds: [b], locked: true });
            expect((await readRippleCandidates(db, box)).get(b)?.blocked).toBe(
                "locked",
            );
            await refused(
                db,
                () => rippleMoves({ db, box, order: [[a], [b]] }),
                /is locked/,
            );
            await setLocked({ db, marcherIds: [b], locked: false });
            await rippleMoves({ db, box, order: [[a], [b]] });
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
                /Draw a box/,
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

        it("dragging its start over an earlier ripple lets that one finish", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a] = ids(marchersAndPages, 1) as [number];
            await sendTo(db, show, 2, [a], () => [100, 300]);
            await sendTo(db, show, 3, [a], () => [200, 200]);
            const [two, three] = [show.box(2), show.box(3)];
            const to = show.at(a, two.end);
            await ripple(db, {
                box: two,
                order: [[a]],
                timing: { start: two.end - 3, gap: 1, counts: 4 },
            });
            const next = await ripple(db, {
                box: three,
                order: [[a]],
                timing: { start: three.start + 2, gap: 1, counts: 4 },
            });
            await resizeTimeline({
                db,
                timelineId: next.timelineId,
                start: three.start - 1,
                end: three.start + 6,
            });
            await timelineResolverSettled();
            expect(await violations(db)).toEqual([]);
            close(show.at(a, two.end + 1), to);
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

        it("isn't merged with a move that is no ripple, either way", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, timelineId } = await rippled(
                db,
                marchersAndPages,
            );
            const others = (await db.select().from(schema.marchers).all())
                .map((m) => m.id)
                .sort((x, y) => x - y);
            const d = others[3]!;
            await sendTo(db, show, 2, [d], () => [300, 100]);
            const page = (await readRippleCandidates(db, box)).get(d)!;
            const move = await splitMarchersIntoNewMove({
                db,
                timelineId: page.timelineId,
                marcherIds: [d],
            });
            for (const [sourceId, targetId] of [
                [timelineId, page.timelineId],
                [move.timeline.id, timelineId],
            ] as const)
                await refused(
                    db,
                    () => mergeMoves({ db, sourceId, targetId }),
                    /Remove the ripple first/,
                );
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

        it("on the page's flag everyone in it has their move to draw a path on: arrived, or not gone yet", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchersAndPages) as [number, number, number];
            await sendTo(db, show, 2, [a, b, c], (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            const from = [a, b, c].map((id) => show.at(id, box.start));
            // The last leaves on the flag itself, and the next page starts under it
            const { timelineId } = await ripple(db, {
                box,
                order: [[a], [b], [c]],
                timing: {
                    start: box.start,
                    gap: (box.end - box.start) / 2,
                    counts: 2,
                },
            });
            await timelineResolverSettled();
            const { resolver } = useTimelineResolverStore.getState();
            const spots = [a, b, c].map((_, k) => ({
                x: 100 + k * 40,
                y: 300,
            }));
            for (const [k, id] of [a, b, c].entries())
                expect(
                    await findPathTarget(db, resolver!, id, box.end),
                ).toMatchObject({
                    timelineId,
                    marcherId: id,
                    from: { x: from[k]![0], y: from[k]![1] },
                    to: spots[k],
                });
            const together = await findGroupDrawTarget(
                db,
                resolver!,
                [a, b, c],
                new Map(),
                box.end,
            );
            expect(together).toMatchObject({
                timelineId,
                group: {
                    members: [a, b, c].map((marcherId, k) => ({
                        marcherId,
                        from: { x: from[k]![0], y: from[k]![1] },
                        to: spots[k],
                    })),
                },
            });
            // The next page's flag is not theirs
            expect(
                (await findPathTarget(db, resolver!, a, show.box(3).end))
                    ?.timelineId,
            ).not.toBe(timelineId);
        });

        it("a path drawn for them all, edited and drawn again follows from where each one starts, whenever they leave", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, timelineId, a, b, c } = await rippled(
                db,
                marchersAndPages,
            );
            const all = [a, b, c].sort((x, y) => x - y);
            const corner: [number, number] = [400, 200];
            const { routeId } = await drawGroupRoute({
                db,
                timelineId,
                marcherIds: all,
                points: [{ at: corner }],
            });
            await timelineResolverSettled();
            const geometry = async () =>
                JSON.parse(
                    (await db
                        .select()
                        .from(schema.timeline_routes)
                        .where(eq(schema.timeline_routes.id, routeId))
                        .get())!.geometry,
                ) as { from: [number, number]; to: [number, number] };
            const middle = await geometry();
            // Every end is worked out afresh when the first and last points change
            await editPathPoints({
                db,
                routeId,
                points: [{ at: [300, 250] }, { at: [420, 260] }],
            });
            expect(await geometry()).toMatchObject({
                from: middle.from,
                to: middle.to,
            });
            await redrawPath({ db, routeId, points: [{ at: corner }] });
            expect(await geometry()).toMatchObject({
                from: middle.from,
                to: middle.to,
            });
            await timelineResolverSettled();
            const { resolver } = useTimelineResolverStore.getState();
            const target = await findGroupTarget(
                db,
                resolver!,
                all,
                new Map(),
                box.end,
            );
            expect(refitNeeded(target!)).toBe(false);
        });

        it("a line in a ripple can't follow a trail, and it says why", async ({
            db,
            marchersAndPages,
        }) => {
            const { timelineId, a, b } = await rippled(db, marchersAndPages);
            await refused(
                db,
                () =>
                    followTrail({
                        db,
                        timelineId,
                        marcherIds: [a, b],
                        points: [{ at: [400, 200] }],
                    }),
                /is in a ripple on this page. Remove the ripple/,
            );
        });

        it("performers with a drawn path keep it as they start to ripple, and as they leave it", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchersAndPages) as [number, number, number];
            await sendTo(db, show, 2, [a, b, c], (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            const page = (await readRippleCandidates(db, box)).get(a)!;
            const all = [a, b, c].sort((x, y) => x - y);
            // One of their own, and one they walk together, one of whom stays with the page
            await drawRoute({
                db,
                timelineId: page.timelineId,
                marcherId: a,
                points: [{ at: [50, 60] }],
            });
            await drawGroupRoute({
                db,
                timelineId: page.timelineId,
                marcherIds: all.filter((id) => id !== a),
                points: [{ at: [400, 200] }],
            });
            await timelineResolverSettled();
            const length = box.end - box.start;
            const walks = (id: number, start: number, counts: number) =>
                [0, 0.25, 0.5, 0.75, 1].map((p) =>
                    show.at(id, start + p * counts),
                );
            const before = new Map(
                all.map((id) => [id, walks(id, box.start, length)]),
            );
            const { timelineId } = await ripple(db, {
                box,
                order: [[a], [b]],
                timing: { start: box.start, gap: 1, counts: 4 },
            });
            await timelineResolverSettled();
            const same = (id: number, start: number, counts: number) =>
                walks(id, start, counts).forEach((p, i) =>
                    close(p, before.get(id)![i]!),
                );
            same(a, box.start, 4);
            same(b, box.start + 1, 4);
            same(c, box.start, length);
            expect(await violations(db)).toEqual([]);
            // One of the two back with the page, then everyone
            await removeRipple({ db, timelineId, only: [b] });
            await timelineResolverSettled();
            same(a, box.start, 4);
            same(b, box.start, length);
            await removeRipple({ db, timelineId });
            await timelineResolverSettled();
            for (const id of all) same(id, box.start, length);
            expect(await violations(db)).toEqual([]);
            for (let i = 0; i < 3; i++) await performUndo(db);
            for (const id of all) same(id, box.start, length);
            for (let i = 0; i < 3; i++) await performRedo(db);
            for (const id of all) same(id, box.start, length);
        });
    });

    describe("dots of performers still on their way", () => {
        /** One leaving two counts before the flag, and one leaving two after it */
        const late = async (
            db: DbConnection,
            marchers: { expectedMarchers: readonly { id: number }[] },
        ) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchers) as [number, number, number];
            await sendTo(db, show, 2, [a, b, c], (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            const gap = (box.end - box.start + 2) / 2;
            const { timelineId } = await ripple(db, {
                box,
                order: [[a], [b], [c]],
                timing: { start: box.start, gap, counts: 5 },
            });
            return { show, box, timelineId, a, b, c };
        };

        it("aren't moved at the flag, but are where they arrive", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, timelineId, b, c } = await late(
                db,
                marchersAndPages,
            );
            for (const marcherId of [b, c])
                for (const kind of ["range", "point"] as const)
                    await refused(
                        db,
                        () =>
                            moveMarchersInTarget({
                                db,
                                target:
                                    kind === "range"
                                        ? { kind, ...box }
                                        : { kind, beat: box.end, box },
                                moves: [{ marcherId, x: 140, y: 340 }],
                            }),
                        /still on its way|Switch to Expert/,
                    );
            const rows = await rowsOf(db, timelineId);
            const end = rows.find((r) => r.marcher === b)!.end;
            await moveMarchersInTarget({
                db,
                target: { kind: "range", start: box.start, end },
                moves: [{ marcherId: b, x: 140, y: 340 }],
            });
            await timelineResolverSettled();
            expect(await rowsOf(db, timelineId)).toEqual(rows);
            close(show.at(b, end), [140, 340]);
        });

        it("clearing the page takes them out of all of the ripple", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, timelineId, a, b, c } = await late(
                db,
                marchersAndPages,
            );
            const from = show.at(b, box.start);
            const result = await moveMarchersInTarget({
                db,
                target: { kind: "range", ...box },
                moves: [b, c].map((marcherId) => ({ marcherId, x: 0, y: 0 })),
                clearPage: true,
            });
            await timelineResolverSettled();
            expect(await violations(db)).toEqual([]);
            expect(result.cleared).toEqual([b, c]);
            expect(
                (await rowsOf(db, timelineId)).map((r) => r.marcher),
            ).toEqual([a]);
            close(show.at(b, box.end), from);
        });
    });

    describe("still finishing on the next page", () => {
        /**
         * On page 2 everyone ripples; `c` leaves four counts before the flag and arrives two after
         * it, and nobody has a move on page 3
         */
        const finishing = async (
            db: DbConnection,
            marchers: { expectedMarchers: readonly { id: number }[] },
        ) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchers) as [number, number, number];
            const all = [a, b, c];
            await moveMarchersInTarget({
                db,
                target: { kind: "range", ...show.box(3) },
                moves: all.map((marcherId) => ({ marcherId, x: 0, y: 0 })),
                clearPage: true,
            });
            await sendTo(db, show, 2, all, (k) => [100 + k * 40, 300]);
            const [box, next] = [show.box(2), show.box(3)];
            const dot = show.at(c, box.end);
            const { timelineId } = await ripple(db, {
                box,
                order: [[a], [b], [c]],
                timing: { start: box.end - 6, gap: 1, counts: 6 },
            });
            return { show, box, next, dot, timelineId, all, a, b, c };
        };

        for (const kind of ["range", "point"] as const)
            it(`a dot dragged there is the next page's, and it still finishes first (${kind})`, async ({
                db,
                marchersAndPages,
            }) => {
                const { show, box, next, dot, timelineId, c } = await finishing(
                    db,
                    marchersAndPages,
                );
                const rows = (await rowsOf(db, timelineId)).map(
                    ({ layer: _, ...r }) => r,
                );
                for (const x of [500, 520]) {
                    await moveMarchersInTarget({
                        db,
                        target:
                            kind === "range"
                                ? { kind, ...next }
                                : { kind, beat: next.end, box: next },
                        moves: [{ marcherId: c, x, y: 100 }],
                    });
                    await timelineResolverSettled();
                    expect(await violations(db)).toEqual([]);
                    expect(
                        (await rowsOf(db, timelineId)).map(
                            ({ layer: _, ...r }) => r,
                        ),
                    ).toEqual(rows);
                    close(show.at(c, box.end + 2), dot);
                    close(show.at(c, next.end), [x, 100]);
                }
                const there = await readRippleCandidates(db, next);
                expect(there.get(c)).toMatchObject({ ...next, rippled: false });
            });

        it("is free to edit on that page in Basic, from the count it arrives on", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, next, dot, c } = await finishing(
                db,
                marchersAndPages,
            );
            const boxes = [1, 2, 3].map(show.box);
            const locked = lockedMarchersByPage(await readBasicRows(db), boxes);
            expect([...locked.get(1)!.keys()]).toContain(c);
            expect([...locked.get(2)!.keys()]).not.toContain(c);
            const drag = (beat: number) =>
                moveMarchersInTarget({
                    db,
                    target: { kind: "point", beat, box: next },
                    moves: [{ marcherId: c, x: 500, y: 100 }],
                });
            await refused(
                db,
                () => drag(box.end + 1),
                /still on its way at this count/,
            );
            await drag(box.end + 2);
            await timelineResolverSettled();
            close(show.at(c, box.end + 2), [500, 100]);
            close(show.at(c, next.end), [500, 100]);
            await performUndo(db);
            await drag(box.end + 4);
            await timelineResolverSettled();
            expect(await violations(db)).toEqual([]);
            close(show.at(c, box.end + 2), dot);
            close(show.at(c, box.end + 4), [500, 100]);
        });

        it("clearing that page leaves the ripple whole", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, next, dot, timelineId, c } = await finishing(
                db,
                marchersAndPages,
            );
            const clear = async () => {
                const result = await moveMarchersInTarget({
                    db,
                    target: { kind: "range", ...next },
                    moves: [{ marcherId: c, x: 0, y: 0 }],
                    clearPage: true,
                });
                await timelineResolverSettled();
                return result;
            };
            const rows = await rowsOf(db, timelineId);
            await clear();
            expect(await rowsOf(db, timelineId)).toEqual(rows);
            // With a move of its own there, only that goes
            await sendTo(db, show, 3, [c], () => [500, 100]);
            expect((await clear()).cleared).toEqual([c]);
            const spans = (all: typeof rows) =>
                all.map((r) => [r.marcher, r.start, r.end]);
            expect(spans(await rowsOf(db, timelineId))).toEqual(spans(rows));
            close(show.at(c, box.end + 2), dot);
            close(show.at(c, next.end), dot);
        });
    });

    it("clearing the page before a ripple that starts early leaves it whole", async ({
        db,
        marchersAndPages,
    }) => {
        const show = await setUp(db);
        const [a, b] = ids(marchersAndPages, 2) as [number, number];
        await sendTo(db, show, 2, [a, b], (k) => [100 + k * 40, 400]);
        await sendTo(db, show, 3, [a, b], (k) => [100 + k * 40, 300]);
        const box = show.box(3);
        const { timelineId } = await ripple(db, {
            box,
            order: [[a], [b]],
            timing: { start: box.start - 3, gap: 1, counts: 4 },
        });
        const rows = await rowsOf(db, timelineId);
        const result = await moveMarchersInTarget({
            db,
            target: { kind: "range", ...show.box(2) },
            moves: [{ marcherId: a, x: 0, y: 0 }],
            clearPage: true,
        });
        expect(result.cleared).toEqual([a]);
        expect(await violations(db)).toEqual([]);
        expect(await rowsOf(db, timelineId)).toEqual(rows);
    });

    describe("a ripple that outlasts the next page's move", () => {
        /** Everyone moves on pages 2 and 3, and ripples on page 2 */
        const both = async (
            db: DbConnection,
            marchers: { expectedMarchers: readonly { id: number }[] },
        ) => {
            const show = await setUp(db);
            const all = ids(marchers);
            await sendTo(db, show, 2, all, (k) => [100 + k * 40, 300]);
            await sendTo(db, show, 3, all, (k) => [100 + k * 40, 200]);
            return { show, all, order: all.map((id) => [id]) };
        };
        const never = /would never get there/;

        it("isn't made, stretched or moved there: nobody would get to that spot", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, order } = await both(db, marchersAndPages);
            const [box, next] = [show.box(2), show.box(3)];
            await refused(
                db,
                () =>
                    rippleMoves({
                        db,
                        box,
                        order,
                        timing: { start: box.start, gap: 7, counts: 4 },
                    }),
                never,
            );
            const { timelineId } = await ripple(db, {
                box,
                order,
                timing: { start: box.start, gap: 5, counts: 4 },
            });
            const end = box.start + 14;
            await refused(
                db,
                () =>
                    resizeTimeline({
                        db,
                        timelineId,
                        start: box.start,
                        end: next.end,
                    }),
                never,
            );
            await refused(
                db,
                () => shiftTimeline({ db, timelineId, delta: next.end - end }),
                never,
            );
        });

        it("stops a flag that would cause it", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, order } = await both(db, marchersAndPages);
            const [box, next] = [show.box(2), show.box(3)];
            await ripple(db, {
                box,
                order,
                timing: { start: box.start + 1, gap: 1, counts: 5 },
            });
            await ripple(db, {
                box: next,
                order,
                timing: { start: next.start, gap: 1, counts: 2 },
            });
            // Three counts on, page 3's ripple still ends after page 2's; one more and it doesn't
            await refused(
                db,
                () =>
                    movePageFlag({
                        db,
                        pageId: show.pages[2]!.id,
                        beat: box.end - 4,
                    }),
                /missesNext/,
            );
            await movePageFlag({
                db,
                pageId: show.pages[2]!.id,
                beat: box.end - 3,
            });
            await timelineResolverSettled();
            for (const [k, id] of order.flat().entries())
                close(show.at(id, next.end), [100 + k * 40, 200]);
        });
    });

    describe("when the pages change", () => {
        const setFlag = async (db: DbConnection, page: Page, beat: number) => {
            await movePageFlag({ db, pageId: page.id, beat });
            await timelineResolverSettled();
            expect(await violations(db)).toEqual([]);
        };
        const offsets = async (
            db: DbConnection,
            timelineId: number,
            from: number,
        ) =>
            (await rowsOf(db, timelineId)).map((r) => [
                r.marcher,
                r.start - from,
                r.end - from,
            ]);

        for (const by of [2, -2])
            it(`goes with its page, keeping everyone's counts (${by})`, async ({
                db,
                marchersAndPages,
            }) => {
                const show = await setUp(db);
                const three = ids(marchersAndPages);
                await sendTo(db, show, 3, three, (k) => [100 + k * 40, 300]);
                const box = show.box(3);
                const { timelineId } = await ripple(db, {
                    box,
                    order: three.map((id) => [id]),
                });
                const counts = await offsets(db, timelineId, box.start);
                const start = await snapshot(db);
                // The flag before it, and then its own: only its page's start matters
                await setFlag(db, show.pages[2]!, box.start + by);
                const moved = await offsets(db, timelineId, box.start + by);
                expect(moved).toEqual(counts);
                await setFlag(db, show.pages[3]!, box.end + by);
                expect(await offsets(db, timelineId, box.start + by)).toEqual(
                    counts,
                );
                await performUndo(db);
                await performUndo(db);
                expect(await snapshot(db)).toEqual(start);
            });

        it("finishes over the next page's move when its page gets shorter", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const three = ids(marchersAndPages);
            await sendTo(db, show, 2, three, (k) => [100 + k * 40, 300]);
            await sendTo(db, show, 3, three, (k) => [200 + k * 40, 200]);
            const box = show.box(2);
            const to = new Map(three.map((id) => [id, show.at(id, box.end)]));
            const { timelineId } = await ripple(db, {
                box,
                order: three.map((id) => [id]),
            });
            const rows = await offsets(db, timelineId, box.start);
            await setFlag(db, show.pages[2]!, box.end - 5);
            expect(await offsets(db, timelineId, box.start)).toEqual(rows);
            for (const [id, , end] of rows)
                close(show.at(id!, box.start + end!), to.get(id!)!);
        });

        it("stops its page's flag before the ripple would be another page's", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const three = ids(marchersAndPages);
            await sendTo(db, show, 2, three, (k) => [100 + k * 40, 300]);
            const { start, end } = show.box(2);
            await moveMarchersInTarget({
                db,
                target: { kind: "range", ...show.box(3) },
                moves: three.map((marcherId) => ({ marcherId, x: 0, y: 0 })),
                clearPage: true,
            });
            const { timelineId } = await ripple(db, {
                box: { start, end },
                order: three.map((id) => [id]),
                timing: { start: start + 3, gap: 1, counts: 3 },
            });
            const pageId = show.pages[2]!.id;
            await refused(
                db,
                () => movePageFlag({ db, pageId, beat: start + 5 }),
                /otherPage/,
            );
            const counts = await offsets(db, timelineId, start);
            await setFlag(db, show.pages[2]!, start + 6);
            await setFlag(db, show.pages[2]!, end);
            expect(await offsets(db, timelineId, start)).toEqual(counts);
        });

        it("isn't cut by a page split across it in Basic", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const three = ids(marchersAndPages);
            await sendTo(db, show, 2, three, (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            const { timelineId } = await ripple(db, {
                box,
                order: three.map((id) => [id]),
            });
            const rows = await rowsOf(db, timelineId);
            await transactionWithHistory(db, "test", (tx) =>
                splitMovesAtBeatInTransaction({
                    tx,
                    beat: box.start + 3,
                    box,
                }),
            );
            expect(await violations(db)).toEqual([]);
            expect(await rowsOf(db, timelineId)).toEqual(rows);
        });

        it("goes when its page is deleted with its moves", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const three = ids(marchersAndPages);
            await sendTo(db, show, 3, three, (k) => [100 + k * 40, 300]);
            const { timelineId } = await ripple(db, {
                box: show.box(3),
                order: three.map((id) => [id]),
                timing: { start: show.box(3).start, gap: 3, counts: 4 },
            });
            await deletePagesWithMoves({
                db,
                pageIds: new Set([show.pages[3]!.id]),
            });
            await timelineResolverSettled();
            expect(await violations(db)).toEqual([]);
            expect(await rowsOf(db, timelineId)).toEqual([]);
            expect(await readRippleMove(db, timelineId)).toBeNull();
        });
    });

    describe("stays on its page", () => {
        /** `n` performers with a move on page 2 and none on page 3 */
        const alone = async (
            db: DbConnection,
            marchers: { expectedMarchers: readonly { id: number }[] },
            n: number,
        ) => {
            const show = await setUp(db);
            const all = ids(marchers, n);
            await sendTo(db, show, 2, all, (k) => [100 + k * 40, 300]);
            await clear(db, show, 3, all);
            return { show, box: show.box(2), all };
        };
        const clear = (
            db: DbConnection,
            show: Show,
            i: number,
            who: readonly number[],
        ) =>
            moveMarchersInTarget({
                db,
                target: { kind: "range", ...show.box(i) },
                moves: who.map((marcherId) => ({ marcherId, x: 0, y: 0 })),
                clearPage: true,
            });

        it("rippling the first ones again leaves the rest as they were, in the same ripple when they'd be the next page's alone", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, all } = await alone(db, marchersAndPages, 3);
            const [a, b, c] = all as [number, number, number];
            const late = box.end - box.start - 1;
            await ripple(db, {
                box,
                order: [[a, b], [c]],
                timing: { start: box.start, gap: late, counts: 3 },
            });
            for (const gap of [1, 2]) {
                const { timelineId } = await ripple(db, {
                    box,
                    order: [[b], [a]],
                    timing: { start: box.start, gap, counts: 3 },
                });
                expect(await rowsOf(db, timelineId)).toMatchObject([
                    { marcher: b, start: box.start },
                    { marcher: a, start: box.start + gap },
                    { marcher: c, start: box.start + late, end: box.end + 2 },
                ]);
                expect(await readRippleBox(db, timelineId)).toEqual(box);
            }
        });

        it("the first 8 of 12 on an 8 count page can be rippled again, or taken out", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const all = ids(marchersAndPages, 12);
            for (const page of [2, 3])
                await sendTo(db, show, page, all, (k) => [
                    100 + k * 30,
                    100 + page * 60,
                ]);
            const box = show.box(2);
            const twelve = {
                box,
                order: all.map((id) => [id]),
                timing: { start: box.start, gap: 1, counts: 4 },
            };
            const first = all.slice(0, 8);
            await ripple(db, twelve);
            const again = await ripple(db, {
                box,
                order: [first],
                timing: { start: box.start, gap: 0, counts: 8 },
            });
            const rows = await rowsOf(db, again.timelineId);
            expect(rows).toHaveLength(12);
            expect(rows.slice(8)).toMatchObject(
                all.slice(8).map((marcher, k) => ({
                    marcher,
                    start: box.start + 8 + k,
                    end: box.start + 12 + k,
                })),
            );
            await performUndo(db);
            await timelineResolverSettled();
            const { timelineId } = (await rippleRows(db))[0]!;
            await removeRipple({ db, timelineId, only: first });
            await timelineResolverSettled();
            expect(
                (await rowsOf(db, timelineId)).map((r) => r.start - box.start),
            ).toEqual([0, 1, 2, 3]);
            expect(await violations(db)).toEqual([]);
        });

        it("closes up when the first ones are cleared off the page", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, all } = await alone(db, marchersAndPages, 2);
            const [a, b] = all as [number, number];
            const gap = box.end - box.start - 1;
            const { timelineId } = await ripple(db, {
                box,
                order: [[a], [b]],
                timing: { start: box.start, gap, counts: 3 },
            });
            await clear(db, show, 2, [a]);
            await timelineResolverSettled();
            expect(await rowsOf(db, timelineId)).toMatchObject([
                { marcher: b, start: box.start, end: box.start + 3 },
            ]);
        });

        it("refuses taking the first ones out when it would close up over a locked one", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, all } = await alone(db, marchersAndPages, 2);
            const [a, b] = all as [number, number];
            const gap = box.end - box.start - 1;
            const { timelineId } = await ripple(db, {
                box,
                order: [[a], [b]],
                timing: { start: box.start, gap, counts: 3 },
            });
            await setLocked({ db, marcherIds: [b], locked: true });
            await refused(
                db,
                () => removeRipple({ db, timelineId, only: [a] }),
                NEXT_PAGES,
            );
        });

        it("refuses splitting off its last ones when they'd be the next page's", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, all } = await alone(db, marchersAndPages, 2);
            const [a, b] = all as [number, number];
            const gap = box.end - box.start - 1;
            const { timelineId } = await ripple(db, {
                box,
                order: [[a], [b]],
                timing: { start: box.start, gap, counts: 3 },
            });
            for (const marcherIds of [[a], [b]])
                await refused(
                    db,
                    () =>
                        splitMarchersIntoNewMove({
                            db,
                            timelineId,
                            marcherIds,
                        }),
                    NEXT_PAGES,
                );
        });

        it("refuses deleting the flag before it when it would be the next page's, so it can't go with that page", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, all } = await alone(db, marchersAndPages, 3);
            const { timelineId } = await ripple(db, {
                box,
                order: all.map((id) => [id]),
                timing: {
                    start: box.start + 1,
                    gap: 1,
                    counts: box.end - box.start,
                },
            });
            const flagBefore = () =>
                deletePageFlags({
                    db,
                    pageIds: new Set([show.pages[1]!.id]),
                });
            await refused(db, flagBefore, NEXT_PAGES);
            await shiftTimeline({ db, timelineId, delta: -1 });
            await flagBefore();
            await deletePagesWithMoves({
                db,
                pageIds: new Set([show.pages[3]!.id]),
            });
            expect(await rowsOf(db, timelineId)).toHaveLength(3);
        });

        /** Twelve who move on every page, rippling on page `page` one count apart over 4 counts */
        const twelve = async (
            db: DbConnection,
            marchers: { expectedMarchers: readonly { id: number }[] },
            page: number,
            n = 12,
        ) => {
            const show = await setUp(db);
            const all = ids(marchers, n);
            for (const p of [2, 3, 4, 5, 6])
                await sendTo(db, show, p, all, (k) => [
                    100 + k * 30,
                    100 + p * 40,
                ]);
            const box = show.box(page);
            const { timelineId } = await ripple(db, {
                box,
                order: all.map((id) => [id]),
                timing: { start: box.start, gap: 1, counts: 4 },
            });
            return { show, box, all, first: all.slice(0, 8), timelineId };
        };

        it("splitting it never moves anyone", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, all, timelineId } = await twelve(
                db,
                marchersAndPages,
                3,
            );
            const beats = Array.from({ length: 16 }, (_, i) => box.start + i);
            const walks = () =>
                all.map((id) => beats.map((beat) => show.at(id, beat)));
            const before = walks();
            for (const after of [3, 6, 8, 10]) {
                const split = await splitTimelineAtBeat({
                    db,
                    timelineId,
                    beat: box.start + after,
                }).then(
                    () => true,
                    () => false,
                );
                await timelineResolverSettled();
                expect(walks()).toEqual(before);
                if (split) await performUndo(db);
                await timelineResolverSettled();
            }
        });

        it("refuses splitting off the first groups of a ripple that goes to one spot each by a shared path", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const all = ids(marchersAndPages, 76);
            const box = show.box(3);
            const groups = [0, 1, 2, 3].map((g) =>
                all.filter((_, i) => i % 4 === g),
            );
            const { timelineId } = await ripple(db, {
                box,
                order: groups,
                timing: { start: box.start, gap: 3, counts: 4 },
            });
            await refused(
                db,
                () =>
                    splitMarchersIntoNewMove({
                        db,
                        timelineId,
                        marcherIds: groups.slice(0, 3).flat(),
                    }),
                /would make page 3's ripple part of page 4/,
            );
        });

        it("refuses closing up where the ripple before would keep them from their spots", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, first, all, timelineId } = await twelve(
                db,
                marchersAndPages,
                3,
                10,
            );
            await ripple(db, {
                box: show.box(2),
                order: all.map((id) => [id]),
                timing: { start: show.box(2).start, gap: 1, counts: 6 },
            });
            await refused(
                db,
                () => removeRipple({ db, timelineId, only: first }),
                /would make page 3's ripple part of page 4/,
            );
        });

        const fronts: Record<
            string,
            (
                db: DbConnection,
                on: Awaited<ReturnType<typeof twelve>>,
            ) => Promise<unknown>
        > = {
            "taking the first ones out": (db, { timelineId, first }) =>
                removeRipple({ db, timelineId, only: first }),
            "deleting the first ones": (db, { first }) =>
                deleteMarchers({ db, marcherIds: new Set(first) }),
        };
        for (const [name, edit] of Object.entries(fronts))
            it(`${name} on the last page closes it up`, async ({
                db,
                marchersAndPages,
            }) => {
                const on = await twelve(db, marchersAndPages, 6);
                await edit(db, on);
                expect(
                    (await rowsOf(db, on.timelineId)).map(
                        (r) => r.start - on.box.start,
                    ),
                ).toEqual([0, 1, 2, 3]);
                expect(await readRippleBox(db, on.timelineId)).toEqual(on.box);
            });

        it("closes up though one of the first ones leaves then in the ripple before too", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, all } = await twelve(db, marchersAndPages, 2, 9);
            const box = show.box(3);
            const back = [...all].reverse();
            const { timelineId } = await ripple(db, {
                box,
                order: back.map((id) => [id]),
                timing: { start: box.start, gap: 1, counts: 4 },
            });
            await removeRipple({ db, timelineId, only: back.slice(0, 8) });
            expect(await rowsOf(db, timelineId)).toMatchObject([
                { marcher: all[0], start: box.start, end: box.start + 4 },
            ]);
        });

        it("rippling the first ones just as they do gives them one of their own, where the rest can stay in theirs", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, all, timelineId } = await twelve(
                db,
                marchersAndPages,
                3,
                8,
            );
            const own = await ripple(db, {
                box,
                order: all.slice(0, 4).map((id) => [id]),
                timing: { start: box.start, gap: 1, counts: 4 },
            });
            expect(
                (await rowsOf(db, own.timelineId)).map((r) => r.marcher),
            ).toEqual(all.slice(0, 4));
            expect(
                (await rowsOf(db, timelineId)).map((r) => r.marcher),
            ).toEqual(all.slice(4));
        });

        it("can't be moved, or made, so late that it would be on no page", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, all, timelineId } = await twelve(
                db,
                marchersAndPages,
                6,
                3,
            );
            await refused(
                db,
                () => shiftTimeline({ db, timelineId, delta: 8 }),
                /leave after the last page/,
            );
            await refused(
                db,
                () =>
                    rippleMoves({
                        db,
                        box,
                        order: all.map((id) => [id]),
                        timing: { start: box.end, gap: 1, counts: 4 },
                    }),
                /leave after the last page|be on this page anymore/,
            );
            await shiftTimeline({ db, timelineId, delta: 7 });
            expect(await readRippleBox(db, timelineId)).toEqual(box);
        });

        it("closes up every page's ripple, whichever was made first, when the first ones are deleted", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, all, first } = await twelve(db, marchersAndPages, 6);
            const pages = [4, 2, 5, 3];
            for (const page of pages)
                await ripple(db, {
                    box: show.box(page),
                    order: all.map((id) => [id]),
                    // An earlier page's takes longer, so it outlasts the next one's
                    timing: {
                        start: show.box(page).start,
                        gap: 1,
                        counts: 6 - page,
                    },
                });
            const before = await snapshot(db);
            await deleteMarchers({ db, marcherIds: new Set(first) });
            await timelineResolverSettled();
            expect(await violations(db)).toEqual([]);
            const ripples = new Set(
                (await rippleRows(db)).map((r) => r.timelineId),
            );
            const starts = await Promise.all(
                [...ripples].map(async (id) =>
                    (await rowsOf(db, id)).map((r) => r.start),
                ),
            );
            expect(starts.sort((a, b) => a[0]! - b[0]!)).toEqual(
                [2, 3, 4, 5, 6].map((page) =>
                    [0, 1, 2, 3].map((k) => show.box(page).start + k),
                ),
            );
            for (const [k, id] of all.slice(8).entries())
                close(show.at(id, show.box(5).end), [100 + (k + 8) * 30, 300]);
            await performUndo(db);
            expect(await snapshot(db)).toEqual(before);
        });

        it("on the last page, the first ones can be rippled again and not split off", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, first, timelineId } = await twelve(
                db,
                marchersAndPages,
                6,
            );
            await refused(
                db,
                () =>
                    splitMarchersIntoNewMove({
                        db,
                        timelineId,
                        marcherIds: first,
                    }),
                /Page 6's ripple would leave after the last page/,
            );
            const again = await ripple(db, {
                box,
                order: [first],
                timing: { start: box.start, gap: 0, counts: 8 },
            });
            expect(await rowsOf(db, again.timelineId)).toHaveLength(12);
            expect(await readRippleBox(db, again.timelineId)).toEqual(box);
        });

        it("rippling some of it just as they do writes nothing", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, first } = await twelve(db, marchersAndPages, 3);
            const asked = {
                box,
                order: [first],
                timing: { start: box.start, gap: 0, counts: 8 },
            };
            await ripple(db, asked);
            const before = await snapshot(db);
            await ripple(db, asked);
            expect(await snapshot(db)).toEqual(before);
        });

        it("two pages' ripples whose performers have each other's counts are left alone by other edits", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const all = ids(marchersAndPages, 9);
            for (const page of [1, 2, 3, 4])
                await sendTo(db, show, page, all, (k) => [
                    100 + k * 30,
                    100 + page * 60,
                ]);
            const across = (page: number, order: readonly number[]) =>
                ripple(db, {
                    box: show.box(page),
                    order: order.map((id) => [id]),
                    timing: { start: show.box(page).start, gap: 1, counts: 4 },
                });
            const back = [...all].reverse();
            // The one who leaves first on page 3 leaves then on page 2 as well
            const first = await across(2, all);
            const second = await across(3, back);
            expect(await readRippleBox(db, first.timelineId)).toEqual(
                show.box(2),
            );
            expect(await readRippleBox(db, second.timelineId)).toEqual(
                show.box(3),
            );
            await performUndo(db);
            await across(4, back);
            // Page 2's now has the counts page 4's had
            await createBeats({
                db,
                newBeats: Array.from({ length: 8 }, () => ({
                    duration: 0.5,
                    include_in_measure: true,
                })),
                startingPosition: 3,
            });
            await timelineResolverSettled();
            expect(await violations(db)).toEqual([]);
        });

        it("refuses clearing the next page when a late ripple would become that page's", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const all = ids(marchersAndPages, 4);
            await sendTo(db, show, 2, all, (k) => [100 + k * 40, 300]);
            await sendTo(db, show, 3, all, (k) => [100 + k * 40, 200]);
            const box = show.box(2);
            await ripple(db, {
                box,
                order: all.map((id) => [id]),
                timing: { start: box.end - 3, gap: 1, counts: 4 },
            });
            await refused(db, () => clear(db, show, 3, all), NEXT_PAGES);
        });

        it("closes up when the first ones are deleted from the show, only when it has to", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, box, all } = await alone(db, marchersAndPages, 3);
            const [a, b, c] = all as [number, number, number];
            const late = box.end - box.start - 1;
            const { timelineId } = await ripple(db, {
                box,
                windows: new Map([
                    [a, { start: box.start, end: box.start + 3 }],
                    [b, { start: box.start + 1, end: box.start + 4 }],
                    [c, { start: box.start + late, end: box.end + 2 }],
                ]),
            });
            const spot = show.at(c, box.end + 2);
            const starts = async () =>
                (await rowsOf(db, timelineId)).map((r) => [
                    r.marcher,
                    r.start - box.start,
                    r.end - box.start,
                ]);
            await deleteMarchers({ db, marcherIds: new Set([a]) });
            expect(await starts()).toEqual([
                [b, 1, 4],
                [c, late, late + 3],
            ]);
            await deleteMarchers({ db, marcherIds: new Set([b]) });
            await timelineResolverSettled();
            expect(await starts()).toEqual([[c, 1, 4]]);
            expect(await violations(db)).toEqual([]);
            await deletePagesWithMoves({
                db,
                pageIds: new Set([show.pages[3]!.id]),
            });
            await timelineResolverSettled();
            close(show.at(c, box.end), spot);
        });
    });

    describe("one that leaves late, with the next page's move after it", () => {
        /** Three on page 2 from its sixth count, who all move on page 3 as well */
        const late = async (
            db: DbConnection,
            marchers: { expectedMarchers: readonly { id: number }[] },
        ) => {
            const show = await setUp(db);
            const all = ids(marchers);
            await sendTo(db, show, 2, all, (k) => [100 + k * 40, 300]);
            await sendTo(db, show, 3, all, (k) => [100 + k * 40, 200]);
            const [box, next] = [show.box(2), show.box(3)];
            const order = all.map((id) => [id]);
            const { timelineId } = await ripple(db, {
                box,
                order,
                timing: { start: box.start + 5, gap: 1, counts: 4 },
            });
            const move = (await db.select().from(schema.timelines).all()).find(
                (t) => t.start_beat === next.start && t.end_beat === next.end,
            )!.id;
            return { show, all, box, next, order, timelineId, move };
        };

        it("keeps its page when the next one is rippled the same way, and that one's deletion leaves it", async ({
            db,
            marchersAndPages,
        }) => {
            const { show, all, box, next, order, timelineId } = await late(
                db,
                marchersAndPages,
            );
            for (const timing of [
                { start: next.start, gap: 1, counts: 4 },
                { start: next.start + 5, gap: 1, counts: 4 },
            ]) {
                const second = await ripple(db, { box: next, order, timing });
                expect(await readRippleBox(db, timelineId)).toEqual(box);
                expect(await readRippleBox(db, second.timelineId)).toEqual(
                    next,
                );
            }
            await deletePagesWithMoves({
                db,
                pageIds: new Set([show.pages[3]!.id]),
            });
            expect(
                (await rowsOf(db, timelineId)).map((r) => r.marcher),
            ).toEqual(all);
        });

        it("keeps its page through a flag put inside the next one", async ({
            db,
            marchersAndPages,
        }) => {
            const { box, next, timelineId } = await late(db, marchersAndPages);
            await addPageFlag({ db, beat: next.start + 4 });
            expect(await readRippleBox(db, timelineId)).toEqual(box);
        });

        const edits: Record<
            string,
            (
                db: DbConnection,
                on: Awaited<ReturnType<typeof late>>,
            ) => Promise<unknown>
        > = {
            "dragging that move": (db, { move }) =>
                shiftTimeline({ db, timelineId: move, delta: 1 }),
            "making it shorter": (db, { move, next }) =>
                resizeTimeline({
                    db,
                    timelineId: move,
                    start: next.start,
                    end: next.end - 1,
                }),
            "starting it later": (db, { move, next }) =>
                resizeTimeline({
                    db,
                    timelineId: move,
                    start: next.start + 1,
                    end: next.end,
                }),
            "splitting it at a count": (db, { move, next }) =>
                splitTimelineAtBeat({
                    db,
                    timelineId: move,
                    beat: next.start + 4,
                }),
            "deleting its flag": (db, { show }) =>
                deletePageFlags({ db, pageIds: new Set([show.pages[3]!.id]) }),
            "a flag one count into it": (db, { next }) =>
                addPageFlag({ db, beat: next.start + 1 }),
        };
        for (const [name, edit] of Object.entries(edits))
            for (const later of [0, 1])
                it(`keeps its page through ${name}, ${5 + later} counts late`, async ({
                    db,
                    marchersAndPages,
                }) => {
                    const on = await late(db, marchersAndPages);
                    const { show, box, timelineId } = on;
                    if (later)
                        await shiftTimeline({ db, timelineId, delta: later });
                    // Room to drag it later
                    if (name === "dragging that move")
                        for (const page of show.pages.slice(4))
                            await deletePagesWithMoves({
                                db,
                                pageIds: new Set([page.id]),
                            });
                    await edit(db, on);
                    expect(await readRippleBox(db, timelineId)).toEqual(box);
                });

        it("refuses deleting that move, or it would be the next page's", async ({
            db,
            marchersAndPages,
        }) => {
            const { move, box, timelineId } = await late(db, marchersAndPages);
            await refused(
                db,
                () => deleteTimelineAndCompare({ db, timelineId: move }),
                NEXT_PAGES,
            );
            expect(await readRippleBox(db, timelineId)).toEqual(box);
        });

        it("can still be dragged there itself, once nobody moves there", async ({
            db,
            marchersAndPages,
        }) => {
            const { all, next, timelineId } = await late(db, marchersAndPages);
            // Sooner first, so that the next page can be cleared
            await shiftTimeline({ db, timelineId, delta: -4 });
            await moveMarchersInTarget({
                db,
                target: { kind: "range", ...next },
                moves: all.map((marcherId) => ({ marcherId, x: 0, y: 0 })),
                clearPage: true,
            });
            await shiftTimeline({ db, timelineId, delta: 5 });
            expect(await readRippleBox(db, timelineId)).toEqual(next);
        });
    });

    describe("taking a page's ripple out", () => {
        it("refuses when the one before it would keep them from the page's spots", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const all = ids(marchersAndPages, 2);
            await sendTo(db, show, 2, all, (k) => [100 + k * 40, 300]);
            await sendTo(db, show, 3, all, (k) => [100 + k * 40, 200]);
            const [box, next] = [show.box(2), show.box(3)];
            const [a, b] = all as [number, number];
            const later = await ripple(db, {
                box: next,
                windows: new Map(
                    all.map((id) => [
                        id,
                        { start: next.start + 2, end: next.end + 2 },
                    ]),
                ),
            });
            await ripple(db, {
                box,
                windows: new Map([
                    [a, { start: box.start, end: next.end }],
                    [b, { start: box.start + 1, end: next.end }],
                ]),
            });
            await refused(
                db,
                () => removeRipple({ db, timelineId: later.timelineId }),
                /would never get there/,
            );
        });

        it("lets those still in the ripple before finish it first", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchersAndPages) as [number, number, number];
            const all = [a, b, c];
            await sendTo(db, show, 2, all, (k) => [100 + k * 40, 300]);
            await sendTo(db, show, 3, all, (k) => [100 + k * 40, 200]);
            const order = [[c], [b], [a]];
            const { timelineId } = await ripple(db, {
                box: show.box(3),
                order,
            });
            await ripple(db, {
                box: show.box(2),
                order,
                timing: { start: show.box(2).start, gap: 2, counts: 5 },
            });
            const arrives = show.box(2).start + 9;
            expect(arrives).toBeGreaterThan(show.box(2).end);
            const spot = show.at(a, arrives);
            const next = show.at(a, show.box(3).end);
            await removeRipple({ db, timelineId });
            await timelineResolverSettled();
            expect(await violations(db)).toEqual([]);
            close(show.at(a, arrives), spot);
            close(show.at(a, show.box(3).end), next);
        });

        it("refuses a locked performer, and leaves the others alone", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b] = ids(marchersAndPages, 2) as [number, number];
            await sendTo(db, show, 2, [a, b], (k) => [100 + k * 40, 300]);
            const { timelineId } = await ripple(db, {
                box: show.box(2),
                order: [[a], [b]],
            });
            await setLocked({ db, marcherIds: [b], locked: true });
            await refused(
                db,
                () => removeRipple({ db, timelineId }),
                /is locked\. Unlock it to take it out of the ripple/,
            );
            await removeRipple({ db, timelineId, only: [a] });
        });
    });

    describe("a flag", () => {
        it("moves later when the next page's ripple then runs past its own flag", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const all = ids(marchersAndPages, 4);
            await sendTo(db, show, 2, all, (k) => [100 + k * 40, 300]);
            await sendTo(db, show, 3, all, (k) => [100 + k * 40, 200]);
            const box = show.box(3);
            await ripple(db, {
                box,
                order: all.map((id) => [id]),
                timing: { start: box.start, gap: 1, counts: 4 },
            });
            const spots = all.map((id) => show.at(id, box.end));
            await movePageFlag({
                db,
                pageId: show.pages[2]!.id,
                beat: box.start + 2,
            });
            await timelineResolverSettled();
            expect(await violations(db)).toEqual([]);
            // Each one gets there four counts after they leave
            all.forEach((id, k) =>
                close(show.at(id, box.start + 6 + k), spots[k]!),
            );
        });

        for (const first of [2, 3])
            for (const by of [0, -1, 1])
                it(`${by ? `moved by ${by} ` : "left alone "}has a ripple finish before the next page's takes over, page ${first}'s made first`, async ({
                    db,
                    marchersAndPages,
                }) => {
                    const show = await setUp(db);
                    const all = ids(marchersAndPages, 2);
                    await sendTo(db, show, 2, all, (k) => [100 + k * 40, 300]);
                    await sendTo(db, show, 3, all, (k) => [100 + k * 40, 200]);
                    const [box, next] = [show.box(2), show.box(3)];
                    const spots = all.map((id) => show.at(id, box.end));
                    const order = all.map((id) => [id]);
                    const both: RippleMoveArgs[] = [
                        {
                            box,
                            order,
                            timing: { start: box.start + 4, gap: 1, counts: 3 },
                        },
                        // Leaves before its page, and before the one before is done
                        {
                            box: next,
                            order,
                            timing: {
                                start: next.start - 3,
                                gap: 1,
                                counts: 4,
                            },
                        },
                    ];
                    for (const args of first === 2 ? both : both.reverse())
                        await ripple(db, args);
                    if (by)
                        await movePageFlag({
                            db,
                            pageId: show.pages[2]!.id,
                            beat: box.end + by,
                        });
                    await timelineResolverSettled();
                    expect(await violations(db)).toEqual([]);
                    all.forEach((id, k) =>
                        close(show.at(id, box.start + 7 + k), spots[k]!),
                    );
                });

        it("moved sooner doesn't cut off a ripple under the next page's", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const all = ids(marchersAndPages, 2);
            await sendTo(db, show, 2, all, (k) => [100 + k * 40, 300]);
            await sendTo(db, show, 3, all, (k) => [100 + k * 40, 200]);
            await sendTo(db, show, 4, all, (k) => [150 + k * 40, 250]);
            const [box, next] = [show.box(2), show.box(3)];
            const spots = all.map((id) => show.at(id, box.end));
            const windows = (start: number, end: number) =>
                new Map(all.map((id) => [id, { start, end }]));
            await ripple(db, {
                box,
                windows: windows(box.end - 4, box.end),
            });
            // Past its own flag, so above page 4's move
            await ripple(db, {
                box: next,
                windows: windows(next.start, next.end + 1),
            });
            await movePageFlag({
                db,
                pageId: show.pages[2]!.id,
                beat: box.end - 2,
            });
            await timelineResolverSettled();
            expect(await violations(db)).toEqual([]);
            all.forEach((id, k) => close(show.at(id, box.end), spots[k]!));
        });

        it("put inside a move keeps it from being rippled there until the move is split", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const all = ids(marchersAndPages, 2);
            await sendTo(db, show, 2, all, (k) => [100 + k * 40, 300]);
            const whole = show.box(2);
            const beat = whole.start + 4;
            await addPageFlag({ db, beat });
            const box = { start: whole.start, end: beat };
            const args = { box, order: all.map((id) => [id]) };
            expect(
                (await readRippleCandidates(db, box)).get(all[0]!)?.blocked,
            ).toBe("longer");
            await refused(
                db,
                () => rippleMoves({ db, ...args }),
                /Split the move/,
            );
            await splitTimelineAtBeat({
                db,
                timelineId: (await readRippleCandidates(db, box)).get(all[0]!)!
                    .timelineId,
                beat,
            });
            await timelineResolverSettled();
            const halfway = all.map((id) => show.at(id, beat));
            await ripple(db, args);
            all.forEach((id, k) =>
                close(show.at(id, box.start + 4 + k), halfway[k]!),
            );
        });
    });

    describe("over exactly its page's counts", () => {
        it("is still a ripple, and a performer who joins the page isn't put in it", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const everyone = (await db.select().from(schema.marchers).all())
                .map((m) => m.id)
                .sort((a, b) => a - b);
            const box = show.box(2);
            // Only two move on the page, and both ripple
            await moveMarchersInTarget({
                db,
                target: { kind: "range", ...box },
                moves: everyone.map((marcherId) => ({ marcherId, x: 0, y: 0 })),
                clearPage: true,
            });
            const [a, b, c] = everyone as [number, number, number];
            await sendTo(db, show, 2, [a, b], (k) => [100 + k * 40, 300]);
            const length = box.end - box.start;
            const timing = { start: box.start, gap: 1, counts: length - 2 };
            await ripple(db, { box, order: [[a], [b]], timing });
            // A page edit clears the page's own move, which has nobody left
            await movePageFlag({
                db,
                pageId: show.pages[4]!.id,
                beat: show.box(4).end - 1,
            });
            const { timelineId } = await ripple(db, {
                box,
                order: [[a], [b]],
                timing: { ...timing, counts: length - 1 },
            });
            const stored = await readStoredTimelineMemberships(db);
            const move = stored.find((t) => t.id === timelineId)!;
            expect(move).toMatchObject({ ...box, ripple: true });
            expect(isPageTimeline(move, stored, [box])).toBe(false);

            await sendTo(db, show, 2, [c], () => [300, 100]);
            expect(await violations(db)).toEqual([]);
            expect(
                (await rowsOf(db, timelineId)).map((r) => r.marcher),
            ).toEqual([a, b]);
            // The new one is the page's move, though it is newer
            const now = await readStoredTimelineMemberships(db);
            const page = now.find(
                (t) => t.marcherIds.has(c) && t.start === box.start,
            )!;
            expect(isPageTimeline(page, now, [box])).toBe(true);
            // Going back and forth over the page's counts is no trouble
            for (const counts of [length - 2, length - 1])
                expect(
                    (
                        await ripple(db, {
                            box,
                            order: [[a], [b]],
                            timing: { ...timing, counts },
                        })
                    ).timelineId,
                ).toBe(timelineId);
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

        it("the .om file On the Move reads says when each one leaves and arrives", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchersAndPages) as [number, number, number];
            await sendTo(db, show, 2, [a, b, c], (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            // The last one arrives two counts into the next page
            const gap = (box.end - box.start - 2) / 2;
            await ripple(db, {
                box,
                order: [[b], [a], [c]],
                timing: { start: box.start, gap, counts: 4 },
            });
            const bytes = await toOpenMarchFile(await toOpenMarchSchema(db), {
                compressed: true,
            });
            const read = await fromOpenMarchSchemaFile(
                new Uint8Array(bytes).buffer,
            );
            const counts = (id: number) =>
                (read.exactPaths ?? [])
                    .filter((e) => e.marcherId === String(id))
                    .map((e) => [
                        e.startTick / TICKS_PER_BEAT - box.start,
                        e.endTick / TICKS_PER_BEAT - box.start,
                    ]);
            expect(counts(b)).toContainEqual([0, 4]);
            expect(counts(a)).toContainEqual([gap, gap + 4]);
            expect(counts(c)).toContainEqual([2 * gap, 2 * gap + 4]);
        });

        it("the .om file has those who leave on the ands leave there, to the tick", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const [a, b, c] = ids(marchersAndPages) as [number, number, number];
            await sendTo(db, show, 2, [a, b, c], (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            await ripple(db, {
                box,
                order: [[a], [b], [c]],
                timing: { start: box.start, gap: 0.5, counts: 3 },
            });
            const om = await toOpenMarchSchema(db);
            const walks = (id: number) =>
                (om.exactPaths ?? [])
                    .filter((e) => e.marcherId === String(id))
                    .map((e) => [
                        e.startTick / TICKS_PER_BEAT - box.start,
                        e.endTick / TICKS_PER_BEAT - box.start,
                    ]);
            expect(walks(a)).toContainEqual([0, 3]);
            expect(walks(b)).toContainEqual([0.5, 3.5]);
            expect(walks(c)).toContainEqual([1, 4]);
        });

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

        it("one who leaves on the flag or after it learns the spot it is going to", async ({
            db,
            marchersAndPages,
        }) => {
            const show = await setUp(db);
            const four = ids(marchersAndPages, 4);
            await sendTo(db, show, 2, four, (k) => [100 + k * 40, 300]);
            const box = show.box(2);
            const length = box.end - box.start;
            const spots = await dots(db);
            // The last three leave at the flag, and half a page and a page after it
            await ripple(db, {
                box,
                order: four.map((id) => [id]),
                timing: { start: box.start, gap: length / 2, counts: 2 },
            });
            const after = await dots(db);
            for (const id of four) {
                close(
                    after.taught(id, show.pages[2]!),
                    spots.taught(id, show.pages[2]!),
                );
                close(
                    after.taught(id, show.pages[1]!),
                    spots.taught(id, show.pages[1]!),
                );
            }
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
