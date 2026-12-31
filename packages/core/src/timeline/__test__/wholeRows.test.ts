/**
 * R-5′: a row that walks its whole path in its own counts (`AssignmentRow.whole`, ADR 0017 §6).
 * It is what a ripple is made of: one move, each marcher leaving and arriving on its own count.
 *
 * Expected positions are worked by hand; the random shows compare the cached resolver with the
 * oracle, and the exact paths a reader plays with the resolver.
 */
import { describe, expect, it } from "vitest";
import { exactPlayer, TICKS_PER_BEAT } from "../exactPath";
import { exactPathsOf } from "../exactPathConvert";
import { createOracle } from "../oracle";
import { createCachedResolver } from "../resolver";
import type { AssignmentRow, TimelineSnapshot, XY } from "../types";
import { walkedPath } from "../walkedPath";
import { expectAgrees } from "./resolverHarness";
import { makeWorld, mulberry32 } from "./showGenerators";

/** `n` marchers on y = 0 move to y = 40, `gap` counts apart, `travel` counts each, from `start`. */
function rippleShow(
    n: number,
    { gap = 1, travel = 4, start = 0, whole = true } = {},
): TimelineSnapshot {
    const ids = Array.from({ length: n }, (_, i) => i + 1);
    const end = start + (n - 1) * gap + travel;
    return {
        marchers: ids.map((id) => ({ id, home: [id * 10, 0] })),
        shapes: {},
        transitions: {
            1: {
                id: 1,
                start,
                end,
                dest: null,
                points: ids.map((id): XY => [id * 10, 40]),
                slots: n,
                style: "direct",
                order: "inherit",
                params: null,
            },
        },
        assignments: ids.map((id, i) => ({
            id,
            marcher: id,
            transition: 1,
            slot: i,
            start: start + i * gap,
            end: start + i * gap + travel,
            layer: 0,
            ...(whole ? { whole: true } : {}),
        })),
    };
}

const y = (r: { positionAt(m: number, b: number): XY }, m: number, b: number) =>
    r.positionAt(m, b)[1];

describe("R-5′: whole rows", () => {
    it("each marcher leaves and arrives on its own counts", () => {
        const r = createCachedResolver(rippleShow(8));
        // M1 walks [0, 4), M3 [2, 6), M8 [7, 11)
        expect([0, 1, 2, 4, 11].map((b) => y(r, 1, b))).toEqual([
            0, 10, 20, 40, 40,
        ]);
        expect([1, 2, 4, 6, 11].map((b) => y(r, 3, b))).toEqual([
            0, 0, 20, 40, 40,
        ]);
        expect([7, 9, 11].map((b) => y(r, 8, b))).toEqual([0, 20, 40]);
    });

    it("without it, a row that ends early stops partway (D-7), as before", () => {
        const r = createCachedResolver(rippleShow(8, { whole: false }));
        expect(y(r, 1, 4)).toBeCloseTo((40 * 4) / 11, 9);
    });

    it("is founding from its own start, so it raises no rebase", () => {
        const r = createCachedResolver(rippleShow(3));
        const [, walk] = r
            .spanInfos(3)
            .filter((s) => s.start >= 0 || s.end < 9);
        expect(walk).toMatchObject({
            start: 2,
            end: 6,
            kind: "founding",
            whole: true,
        });
        expect(r.diagnostics()).toEqual([]);
        expect(createOracle(rippleShow(3)).diagnostics()).toEqual([]);
    });

    it("a later move that takes over partway starts from where it was, then continues", () => {
        // M1's own move is [0, 8); another move holds it over [2, 4)
        const db = rippleShow(1, { travel: 8 });
        db.transitions[2] = {
            ...db.transitions[1]!,
            id: 2,
            start: 2,
            end: 4,
            points: [[10, 100]],
        };
        db.assignments.push({
            id: 2,
            marcher: 1,
            transition: 2,
            slot: 0,
            start: 2,
            end: 4,
            layer: 1,
        });
        const r = createCachedResolver(db);
        expect(y(r, 1, 2)).toBe(10);
        expect(y(r, 1, 4)).toBe(100);
        // The rest of its own counts take it to its spot
        expect(y(r, 1, 6)).toBe(70);
        expect(y(r, 1, 8)).toBe(40);
        expectAgrees(r, db);
    });

    it("a late arrival finishes before its next move, which then takes the counts left", () => {
        // The page's own move is [8, 16); M8 of the ripple only arrives on 11
        const db = rippleShow(8);
        db.assignments = db.assignments.map((a) => ({ ...a, layer: 1 }));
        db.transitions[2] = {
            ...db.transitions[1]!,
            id: 2,
            start: 8,
            end: 16,
            points: db.marchers.map((m): XY => [m.home[0], 80]),
        };
        for (const m of db.marchers)
            db.assignments.push({
                id: 100 + m.id,
                marcher: m.id,
                transition: 2,
                slot: m.id - 1,
                start: 8,
                end: 16,
                layer: 0,
            });
        const r = createCachedResolver(db);
        expect(y(r, 1, 12)).toBe(60);
        expect(y(r, 8, 11)).toBe(40);
        expect(y(r, 8, 13.5)).toBe(60);
        expect(y(r, 8, 16)).toBe(80);
        expectAgrees(r, db);
    });

    it("walks its whole drawn path, and is not read on follow the leader", () => {
        const db = rippleShow(2, { travel: 4 });
        db.routes = {
            1: {
                geometry: {
                    v: 1,
                    from: [20, 0],
                    to: [20, 40],
                    points: [{ id: "a", at: [60, 0] }],
                },
            },
        };
        db.lanes = { 1: { transition: 1, slot: 1, route: 1, offset: null } };
        const r = createCachedResolver(db);
        const half = (40 + Math.hypot(40, 40)) / 2;
        // M2 leaves on 1 and arrives on 5: halfway along the drawn path on 3
        const d = half - 40;
        expect(r.positionAt(2, 3)[0]).toBeCloseTo(60 - d / Math.SQRT2, 9);
        expect(r.positionAt(2, 5)).toEqual([20, 40]);
        expectAgrees(r, db);

        const ftl = rippleShow(3);
        ftl.shapes = {
            1: {
                kind: "line",
                geometry: {
                    points: [
                        [0, 40],
                        [40, 40],
                    ],
                },
            },
        };
        ftl.transitions[1] = {
            ...ftl.transitions[1]!,
            style: "follow_the_leader",
            dest: 1,
            points: undefined,
            params: { waypoints: [] },
        };
        const plain = structuredClone(ftl);
        for (const a of plain.assignments) delete a.whole;
        const a = createCachedResolver(ftl);
        const b = createCachedResolver(plain);
        for (const m of [1, 2, 3])
            for (let beat = 0; beat <= 6; beat += 0.5)
                expect(a.positionAt(m, beat)).toEqual(b.positionAt(m, beat));
    });

    it("turning it on and off rebuilds just what it changes", () => {
        const db = rippleShow(4, { whole: false });
        const r = createCachedResolver(db);
        r.warmAll();
        const before = { ...db.assignments[1]! };
        const after: AssignmentRow = { ...before, whole: true };
        db.assignments[1] = after;
        const change = (x: AssignmentRow) => ({
            ...x,
            whole: x.whole ? 1 : 0,
        });
        const report = r.notify({
            changes: [
                {
                    table: "assignments",
                    rowId: after.id,
                    before: change(before),
                    after: change(after),
                },
            ],
        });
        expect(report.marchersRebuilt).toEqual([2]);
        expectAgrees(r, db);
    });
});

describe("R-5″: leaving and arriving partway through a count", () => {
    /** One marcher over [2, 7), leaving on the and of 2 and arriving on the and of 6 */
    const andCounts = () => {
        const db = rippleShow(1, { start: 2, travel: 5 });
        Object.assign(db.assignments[0]!, { late: 240, early: 240 });
        return db;
    };

    it("stands until it leaves, walks its counts, and stands from when it arrives", () => {
        const db = andCounts();
        const r = createCachedResolver(db);
        expect(
            [2, 2.5, 3.5, 4.5, 6.5, 6.75, 7, 9].map((b) => y(r, 1, b)),
        ).toEqual([0, 0, 10, 20, 40, 40, 40, 40]);
        expectAgrees(r, db);
        expect(r.diagnostics()).toEqual([]);
    });

    it("a line of 64 leaves one after another inside 8 counts", () => {
        const db = rippleShow(64, { travel: 4 });
        db.transitions[1]!.end = 8;
        db.assignments = db.assignments.map((a, i) => {
            const ticks = Math.round((i * 4 * TICKS_PER_BEAT) / 63);
            const start = Math.floor(ticks / TICKS_PER_BEAT);
            const late = ticks % TICKS_PER_BEAT;
            return {
                ...a,
                start,
                end: start + 4 + (late ? 1 : 0),
                ...(late ? { late, early: TICKS_PER_BEAT - late } : {}),
            };
        });
        const r = createCachedResolver(db);
        const at2 = db.marchers.map((m) => y(r, m.id, 2));
        // Nobody level with the next while they go, and everyone there by the end of 8
        for (let i = 1; i < 32; i++) expect(at2[i]!).toBeLessThan(at2[i - 1]!);
        expect(db.marchers.map((m) => y(r, m.id, 8))).toEqual(
            db.marchers.map(() => 40),
        );
        expectAgrees(r, db);
    });

    it("what is drawn and exported waits and walks as it plays", () => {
        const db = andCounts();
        const r = createCachedResolver(db);
        const { segments } = walkedPath(db, r, 1, 0, 9);
        expect(segments).toHaveLength(1);
        expect(segments[0]).toMatchObject({ start: 2.5, end: 6.5 });
        const [move] = exactPathsOf(db, r);
        expect(move).toMatchObject({ start: 2.5, end: 6.5 });
        const player = exactPlayer(move!.path);
        for (let b = 2.5; b <= 6.5; b += 0.25)
            expect(
                player.pointAt((b - move!.start) * TICKS_PER_BEAT)[1],
            ).toBeCloseTo(y(r, 1, b), 6);
    });

    it("one squeezed until nothing is left of its walk takes all its counts", () => {
        const db = rippleShow(1, { start: 2, travel: 1 });
        Object.assign(db.assignments[0]!, { late: 240, early: 240 });
        const r = createCachedResolver(db);
        expect([2, 2.5, 3].map((b) => y(r, 1, b))).toEqual([0, 20, 40]);
        expectAgrees(r, db);
    });

    it("is read from the change log", () => {
        const db = rippleShow(2);
        const r = createCachedResolver(db);
        r.warmAll();
        const before = { ...db.assignments[1]! };
        const after: AssignmentRow = {
            ...before,
            end: 6,
            late: 240,
            early: 240,
        };
        db.assignments[1] = after;
        db.transitions[1]!.end = 6;
        const image = (x: AssignmentRow) => ({
            ...x,
            whole: 1,
            late: x.late ?? 0,
            early: x.early ?? 0,
        });
        r.notify({
            changes: [
                {
                    table: "assignments",
                    rowId: after.id,
                    before: image(before),
                    after: image(after),
                },
            ],
        });
        expect(y(r, 2, 1.5)).toBe(0);
        expect(y(r, 2, 3.5)).toBe(20);
        expectAgrees(r, db);
    });
});

describe("R-5′: exact paths and drawn paths", () => {
    it("the exported walk starts and ends on the marcher's own counts", () => {
        const db = rippleShow(8, { start: 1 });
        const moves = exactPathsOf(db, createCachedResolver(db));
        expect(moves.map((m) => [m.marcherId, m.start, m.end])).toEqual(
            db.assignments.map((a) => [a.marcher, a.start, a.end]),
        );
    });

    it.each([1, 9, 17])(
        "random shows from seed %i: every reader agrees",
        (from) => {
            for (let seed = from; seed < from + 8; seed++) {
                const { db } = makeWorld(seed, false);
                const R = mulberry32(seed);
                for (const a of db.assignments) {
                    if (R() < 0.6) a.whole = true;
                    if (R() < 0.5) a.late = Math.floor(R() * TICKS_PER_BEAT);
                    if (R() < 0.5) a.early = Math.floor(R() * TICKS_PER_BEAT);
                }
                const r = createCachedResolver(db);
                expectAgrees(r, db);
                for (const m of exactPathsOf(db, r)) {
                    const player = exactPlayer(m.path);
                    for (let b = m.start; b <= m.end; b += 0.5) {
                        const p = player.pointAt(
                            (b - m.start) * TICKS_PER_BEAT,
                        );
                        const q = r.positionAt(m.marcherId, b);
                        expect(
                            Math.hypot(p[0] - q[0], p[1] - q[1]),
                            `seed ${seed} M${m.marcherId}@${b}`,
                        ).toBeLessThan(0.2);
                    }
                    const walked = walkedPath(
                        db,
                        r,
                        m.marcherId,
                        m.start,
                        m.end,
                    );
                    const last = walked.segments.at(-1);
                    expect(last?.to).toBeDefined();
                }
            }
        },
    );
});
