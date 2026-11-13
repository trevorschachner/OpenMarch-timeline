// @vitest-environment node
/**
 * Migration 0019 (ADR 0015) on a file from before it: the three camera track tables arrive, every
 * row the file had stays, and the tables hold their rules.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
    createNewTimelineShow,
    migrationsFolder,
    withDb,
} from "../../__test__/convertOnOpenFixtures";
import {
    migrationAt,
    rollBackMigrationsFrom,
} from "../../__test__/migrationRollback";
import {
    migrateFile,
    normalizedSchema,
    rowsOf,
} from "../../legacyFork/__test__/forkFileFixtures";

const CAMERA_TABLES = [
    "camera_presets",
    "camera_shot_marchers",
    "camera_shots",
];

/** Rows in the tables a show already has, some of which the camera tables point at. */
const SHOW_ROWS = `
    INSERT INTO beats (id, duration, position) VALUES (1, 0.5, 1), (2, 0.5, 2), (3, 0.5, 3);
    INSERT INTO measures (id, start_beat) VALUES (1, 1);
    INSERT INTO marchers (id, section, drill_prefix, drill_order, home_x, home_y)
        VALUES (1, 'Trumpet', 'T', 1, 10, 20), (2, 'Trumpet', 'T', 2, 30, 40);
    INSERT INTO marchers (id, section, drill_prefix, drill_order, type) VALUES (3, 'Prop', 'PROP', 1, 'item');
    INSERT INTO items (id, marcher_id, kind, surface_type) VALUES (1, 3, 'prop', 'floor');
    INSERT INTO item_geometry (item_id, beat_id, outline_type, width, depth) VALUES (1, 1, 'rectangle', 2, 3);
    INSERT INTO view3d_venue (id, json_data) VALUES (1, '{"version":1}');
`;
const KEPT_TABLES = [
    "beats",
    "measures",
    "marchers",
    "items",
    "item_geometry",
    "view3d_venue",
    "field_properties",
    "utility",
    "timelines",
];

const tableNames = (db: DatabaseSync) =>
    (
        db
            .prepare(
                "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
            )
            .all() as { name: string }[]
    ).map((t) => t.name);

const SHOT = `INSERT INTO camera_shots (id, beat_id, rig, subject_json, tightness, move, transition)
    VALUES (1, 2, 'builtin:pressBox', '{"kind":"set"}', 'medium', 'hold', 'cut')`;

describe("0019_camera_shots", () => {
    let dir: string;
    let file: string;
    beforeEach(async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), "om-0019-"));
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "debug").mockImplementation(() => {});
        file = path.join(dir, "show.dots");
        await createNewTimelineShow(file);
    });
    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    it("only creates tables and indexes", () => {
        const sql = fs.readFileSync(
            path.join(migrationsFolder, "0019_camera_shots.sql"),
            "utf-8",
        );
        for (const statement of sql.split("--> statement-breakpoint"))
            expect(statement.trim()).toMatch(
                /^CREATE (TABLE|INDEX|UNIQUE INDEX) `camera_/,
            );
    });

    it("is dated after the page-era drop, so every file runs it last", () => {
        expect(migrationAt(19).tag).toBe("0019_camera_shots");
        expect(migrationAt(19).when).toBeGreaterThan(migrationAt(18).when);
    });

    it("brings a file from before it up to a new file, keeping every row", async () => {
        const fresh = withDb(file, normalizedSchema);
        withDb(file, (db) => db.exec(SHOW_ROWS));
        const rows = () =>
            withDb(file, (db) =>
                Object.fromEntries(KEPT_TABLES.map((t) => [t, rowsOf(db, t)])),
            );
        const before = rows();

        rollBackMigrationsFrom(file, 19);
        withDb(file, (db) => {
            for (const table of CAMERA_TABLES)
                expect(tableNames(db)).not.toContain(table);
        });
        expect(rows()).toEqual(before);

        await migrateFile(file);

        expect(withDb(file, normalizedSchema)).toEqual(fresh);
        expect(rows()).toEqual(before);
        withDb(file, (db) => {
            for (const table of CAMERA_TABLES)
                expect(rowsOf(db, table)).toEqual([]);
            expect(
                db
                    .prepare(
                        "SELECT count(*) AS n FROM __drizzle_migrations WHERE created_at = ?",
                    )
                    .get(migrationAt(19).when),
            ).toEqual({ n: 1 });
        });
    });

    it("leaves a file that already has it alone", async () => {
        withDb(file, (db) => {
            db.exec(SHOW_ROWS);
            db.exec(SHOT);
        });
        await migrateFile(file);
        withDb(file, (db) =>
            expect(rowsOf(db, "camera_shots")).toHaveLength(1),
        );
    });

    describe("the tables", () => {
        const open = (fn: (db: DatabaseSync) => void) =>
            withDb(file, (db) => {
                db.exec("PRAGMA foreign_keys = ON");
                db.exec(SHOW_ROWS);
                fn(db);
            });

        it("default a shot's settings to empty JSON and its transition length to none", () => {
            open((db) => {
                db.exec(SHOT);
                expect(
                    db
                        .prepare(
                            "SELECT rig_settings_json, move_settings_json, transition_length, notes FROM camera_shots",
                        )
                        .get(),
                ).toEqual({
                    rig_settings_json: "{}",
                    move_settings_json: "{}",
                    transition_length: null,
                    notes: null,
                });
            });
        });

        it("refuse JSON that doesn't parse", () => {
            open((db) => {
                for (const column of [
                    "rig_settings_json",
                    "subject_json",
                    "move_settings_json",
                ]) {
                    db.exec("DELETE FROM camera_shots");
                    db.exec(SHOT);
                    expect(() =>
                        db.exec(
                            `UPDATE camera_shots SET ${column} = '{not json'`,
                        ),
                    ).toThrow(/CHECK/);
                }
                expect(() =>
                    db.exec(
                        "INSERT INTO camera_presets (name, json) VALUES ('Mine', 'nope')",
                    ),
                ).toThrow(/CHECK/);
                db.exec(
                    "INSERT INTO camera_presets (name, json) VALUES ('Mine', '{}')",
                );
            });
        });

        it("refuse a transition shorter than one count, or not a whole number", () => {
            open((db) => {
                db.exec(SHOT);
                for (const bad of ["0", "-1", "1.5", "'two'"])
                    expect(
                        () =>
                            db.exec(
                                `UPDATE camera_shots SET transition_length = ${bad}`,
                            ),
                        bad,
                    ).toThrow(/CHECK/);
                db.exec("UPDATE camera_shots SET transition_length = 4");
            });
        });

        it("refuse a shot on a beat the show doesn't have", () => {
            open((db) => {
                expect(() =>
                    db.exec(SHOT.replace("(1, 2,", "(1, 99,")),
                ).toThrow(/FOREIGN KEY/);
            });
        });

        it("allow two shots on one beat", () => {
            open((db) => {
                db.exec(SHOT);
                db.exec(SHOT.replace("(1, 2,", "(2, 2,"));
                expect(rowsOf(db, "camera_shots")).toHaveLength(2);
            });
        });

        it("take a shot with its beat, and a set's marcher with the marcher or the shot", () => {
            open((db) => {
                db.exec(SHOT);
                db.exec(
                    "INSERT INTO camera_shot_marchers (shot_id, marcher_id) VALUES (1, 1), (1, 2)",
                );
                expect(() =>
                    db.exec(
                        "INSERT INTO camera_shot_marchers (shot_id, marcher_id) VALUES (1, 1)",
                    ),
                ).toThrow(/UNIQUE/);

                db.exec("DELETE FROM marchers WHERE id = 1");
                expect(
                    db
                        .prepare("SELECT marcher_id FROM camera_shot_marchers")
                        .all(),
                ).toEqual([{ marcher_id: 2 }]);

                db.exec("DELETE FROM beats WHERE id = 2");
                expect(rowsOf(db, "camera_shots")).toEqual([]);
                expect(rowsOf(db, "camera_shot_marchers")).toEqual([]);
            });
        });
    });
});
