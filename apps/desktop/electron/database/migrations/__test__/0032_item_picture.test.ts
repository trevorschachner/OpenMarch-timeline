// @vitest-environment node
/**
 * Migration 0032 gives items an optional picture and the faces it is on
 * (docs/3d/starter-props.md). A file saved before it opens with every prop kept, with no picture,
 * and ends with a new file's schema.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
    createNewTimelineShow,
    withDb,
} from "../../__test__/convertOnOpenFixtures";
import { rollBackMigrationsFrom } from "../../__test__/migrationRollback";
import {
    migrateFile,
    normalizedSchema,
} from "../../legacyFork/__test__/forkFileFixtures";

const itemColumns = (file: string) =>
    withDb(file, (db) =>
        (
            db.prepare("SELECT name FROM pragma_table_info('items')").all() as {
                name: string;
            }[]
        ).map((c) => c.name),
    );

describe("0032_item_picture", () => {
    let dir: string;
    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), "om-0032-"));
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "debug").mockImplementation(() => {});
    });
    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    it("adds the columns in place to a file from before it, keeping every prop with no picture", async () => {
        const file = path.join(dir, "show.dots");
        await createNewTimelineShow(file);
        const fresh = withDb(file, normalizedSchema);

        rollBackMigrationsFrom(file, 32);
        expect(itemColumns(file)).toContain("form");
        expect(itemColumns(file)).not.toContain("picture");
        expect(itemColumns(file)).not.toContain("picture_faces");
        withDb(file, (db) =>
            db.exec(`
                INSERT INTO marchers (id, section, drill_prefix, drill_order, type) VALUES
                    (100, 'Prop', 'PROP', 1, 'item');
                INSERT INTO items (id, marcher_id, kind, surface_type, color, form) VALUES
                    (1, 100, 'prop', 'obstacle', 'rgba(1, 2, 3, 1)', 'ramp');
            `),
        );

        await migrateFile(file);

        expect(withDb(file, normalizedSchema)).toEqual(fresh);
        expect(
            withDb(file, (db) =>
                db
                    .prepare(
                        "SELECT id, color, form, picture, picture_faces FROM items",
                    )
                    .all()
                    .map((row) => ({ ...(row as object) })),
            ),
        ).toEqual([
            {
                id: 1,
                color: "rgba(1, 2, 3, 1)",
                form: "ramp",
                picture: null,
                picture_faces: null,
            },
        ]);
    });

    it("keeps faces this build doesn't know, so a newer build's prop survives a save here", async () => {
        const file = path.join(dir, "show.dots");
        await createNewTimelineShow(file);
        withDb(file, (db) => {
            db.exec(
                "INSERT INTO marchers (id, section, drill_prefix, drill_order, type) VALUES (100, 'Prop', 'PROP', 1, 'item')",
            );
            db.exec(
                "INSERT INTO items (id, marcher_id, kind, surface_type, picture_faces) VALUES (1, 100, 'prop', 'obstacle', 'left,right')",
            );
            expect(
                db.prepare("SELECT picture_faces FROM items").get(),
            ).toMatchObject({ picture_faces: "left,right" });
        });
    });
});
