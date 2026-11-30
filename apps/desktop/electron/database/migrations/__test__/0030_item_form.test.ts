// @vitest-environment node
/**
 * Migration 0030 gives items an optional form, a ramp or stairs (docs/3d/starter-props.md). A file
 * saved before it opens with every item kept as a block (no form) and ends with a new file's
 * schema.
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

describe("0030_item_form", () => {
    let dir: string;
    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), "om-0030-"));
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "debug").mockImplementation(() => {});
    });
    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    it("adds the column in place to a file from before it, keeping every item as a block", async () => {
        const file = path.join(dir, "show.dots");
        await createNewTimelineShow(file);
        const fresh = withDb(file, normalizedSchema);

        rollBackMigrationsFrom(file, 30);
        expect(itemColumns(file)).not.toContain("form");
        withDb(file, (db) =>
            db.exec(`
                INSERT INTO marchers (id, section, drill_prefix, drill_order, type) VALUES
                    (100, 'Prop', 'PROP', 1, 'item');
                INSERT INTO items (id, marcher_id, kind, surface_type, color, model, locked) VALUES
                    (1, 100, 'prop', 'platform', 'rgba(1, 2, 3, 1)', NULL, 1);
            `),
        );

        await migrateFile(file);

        expect(withDb(file, normalizedSchema)).toEqual(fresh);
        expect(
            withDb(file, (db) =>
                db
                    .prepare(
                        "SELECT id, marcher_id, kind, surface_type, color, model, locked, form FROM items",
                    )
                    .all()
                    .map((row) => ({ ...row })),
            ),
        ).toEqual([
            {
                id: 1,
                marcher_id: 100,
                kind: "prop",
                surface_type: "platform",
                color: "rgba(1, 2, 3, 1)",
                model: null,
                locked: 1,
                form: null,
            },
        ]);
    });

    it("keeps a form this build doesn't know, so a newer build's prop survives a save here", async () => {
        const file = path.join(dir, "show.dots");
        await createNewTimelineShow(file);
        withDb(file, (db) => {
            db.exec(
                "INSERT INTO marchers (id, section, drill_prefix, drill_order, type) VALUES (100, 'Prop', 'PROP', 1, 'item')",
            );
            db.exec(
                "INSERT INTO items (id, marcher_id, kind, surface_type, form) VALUES (1, 100, 'prop', 'obstacle', 'quarter-pipe')",
            );
            expect(
                db.prepare("SELECT form FROM items").get() as { form: string },
            ).toMatchObject({ form: "quarter-pipe" });
        });
    });
});
