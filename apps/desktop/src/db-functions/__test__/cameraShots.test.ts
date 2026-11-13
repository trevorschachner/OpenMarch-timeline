import { describe, expect, vi } from "vitest";
import { count, eq } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { getTestWithHistory } from "@/test/history";
import { performRedo, performUndo, transactionWithHistory } from "../history";
import { deleteMarchers } from "../marcher";
import {
    createCameraPresetsInTransaction,
    createCameraShotsInTransaction,
    deleteCameraPresetsInTransaction,
    deleteCameraShotsInTransaction,
    getCameraPresets,
    getCameraShots,
    replaceCameraTrack,
    updateCameraPresetsInTransaction,
    updateCameraShotsInTransaction,
    type NewCameraShotArgs,
} from "../cameraShots";
import type { CameraShotValuesInput } from "@/view3d/core/cameraTrack";

const beatIds = async (db: DbConnection) =>
    (
        await db
            .select({ id: schema.beats.id })
            .from(schema.beats)
            .orderBy(schema.beats.position)
            .limit(6)
            .all()
    ).map((b) => b.id);

const marcherIds = async (db: DbConnection) =>
    (
        await db
            .select({ id: schema.marchers.id })
            .from(schema.marchers)
            .orderBy(schema.marchers.id)
            .limit(4)
            .all()
    ).map((m) => m.id);

const rows = async (db: DbConnection, table: SQLiteTable) =>
    (await db.select({ c: count() }).from(table).get())?.c;

const pressBox: CameraShotValuesInput = {
    rig: "builtin:pressBox",
    subject: { kind: "band" },
    tightness: "medium",
    move: "hold",
    transition: "cut",
};

const lowTrack: CameraShotValuesInput = {
    rig: "builtin:lowSideline",
    rigSettings: { side: 2 },
    subject: { kind: "section", section: "Trumpet" },
    tightness: "tight",
    move: "track",
    moveSettings: { meters: 30 },
    transition: "smooth",
    transitionLength: 2,
    notes: "Brass hit the front",
};

const create = (db: DbConnection, newShots: NewCameraShotArgs[]) =>
    transactionWithHistory(db, "createCameraShots", (tx) =>
        createCameraShotsInTransaction({ tx, newShots }),
    );

describeDbTests("cameraShots", (it) => {
    const testWithHistory = getTestWithHistory(it, [
        schema.camera_shots,
        schema.camera_shot_marchers,
        schema.camera_presets,
    ]);

    describe("reading", () => {
        it("reads a show with no shots as an empty track", async ({ db }) => {
            expect(await getCameraShots({ db })).toEqual([]);
            expect(await getCameraPresets({ db })).toEqual([]);
        });

        it("skips a row that doesn't match the format, and reads the rest", async ({
            db,
            beats,
        }) => {
            expect(beats).toBeDefined();
            const [, beat] = await beatIds(db);
            vi.spyOn(console, "warn").mockImplementation(() => {});
            const [good] = await create(db, [
                { beatId: beat, values: pressBox },
            ]);
            await db
                .insert(schema.camera_shots)
                .values({
                    beat_id: beat,
                    rig: "builtin:blimp",
                    subject_json: '{"kind":"band"}',
                    tightness: "medium",
                    move: "hold",
                    transition: "cut",
                })
                .run();
            expect((await getCameraShots({ db })).map((s) => s.id)).toEqual([
                good.id,
            ]);
        });
    });

    describe("createCameraShotsInTransaction", () => {
        testWithHistory(
            "stores shots on their beats with their values",
            async ({ db, beats, expectNumberOfChanges }) => {
                expect(beats).toBeDefined();
                const [, first, , later] = await beatIds(db);

                const created = await create(db, [
                    { beatId: first, values: pressBox },
                    { beatId: later, values: lowTrack },
                ]);

                expect(created).toMatchObject([
                    {
                        beatId: first,
                        rig: "builtin:pressBox",
                        rigSettings: {},
                        subject: { kind: "band" },
                        moveSettings: {},
                        transitionLength: null,
                        notes: null,
                        marcherIds: [],
                    },
                    { beatId: later, ...lowTrack, marcherIds: [] },
                ]);
                expect(await getCameraShots({ db })).toEqual(created);
                await expectNumberOfChanges.test(db, 1);
            },
        );

        testWithHistory(
            "stores every kind of subject",
            async ({ db, beats, marchers }) => {
                expect(beats).toBeDefined();
                expect(marchers).toBeDefined();
                const [, beat] = await beatIds(db);
                const [marcher] = await marcherIds(db);
                const subjects: CameraShotValuesInput["subject"][] = [
                    { kind: "band" },
                    { kind: "center" },
                    { kind: "section", section: "Trumpet" },
                    { kind: "tag", tagId: 1 },
                    { kind: "marcher", marcherId: marcher },
                    { kind: "region", minX: -10, maxX: 10, minZ: -30, maxZ: 0 },
                    { kind: "spot", x: 4, z: -12 },
                ];
                const created = await create(
                    db,
                    subjects.map((subject) => ({
                        beatId: beat,
                        values: { ...pressBox, subject },
                    })),
                );
                expect(created.map((s) => s.subject)).toEqual(subjects);
            },
        );

        testWithHistory(
            "stores a hand-picked set's marchers, each once",
            async ({ db, beats, marchers }) => {
                expect(beats).toBeDefined();
                expect(marchers).toBeDefined();
                const [, beat] = await beatIds(db);
                const [a, b, c] = await marcherIds(db);

                const [shot] = await create(db, [
                    {
                        beatId: beat,
                        values: { ...pressBox, subject: { kind: "set" } },
                        marcherIds: [c, a, c, b],
                    },
                ]);

                expect(shot.subject).toEqual({ kind: "set" });
                expect(shot.marcherIds).toEqual([a, b, c]);
                expect(await rows(db, schema.camera_shot_marchers)).toBe(3);
            },
        );

        it("ignores marchers given for a subject that isn't a set", async ({
            db,
            beats,
            marchers,
        }) => {
            expect(beats).toBeDefined();
            expect(marchers).toBeDefined();
            const [, beat] = await beatIds(db);
            const [shot] = await create(db, [
                {
                    beatId: beat,
                    values: pressBox,
                    marcherIds: await marcherIds(db),
                },
            ]);
            expect(shot.marcherIds).toEqual([]);
            expect(await rows(db, schema.camera_shot_marchers)).toBe(0);
        });

        it("refuses a shot the Director doesn't understand, and writes none of the batch", async ({
            db,
            beats,
        }) => {
            expect(beats).toBeDefined();
            const [, beat] = await beatIds(db);
            for (const bad of [
                { rig: "blimp:1" },
                { move: "barrelRoll" },
                { transitionLength: 0 },
                { subject: { kind: "everyone" } },
            ])
                await expect(
                    create(db, [
                        { beatId: beat, values: pressBox },
                        {
                            beatId: beat,
                            values: {
                                ...pressBox,
                                ...bad,
                            } as CameraShotValuesInput,
                        },
                    ]),
                ).rejects.toThrow();
            expect(await rows(db, schema.camera_shots)).toBe(0);
        });

        it("refuses a beat the show doesn't have", async ({ db }) => {
            await expect(
                create(db, [{ beatId: 987654, values: pressBox }]),
            ).rejects.toThrow();
            expect(await rows(db, schema.camera_shots)).toBe(0);
        });
    });

    describe("updateCameraShotsInTransaction", () => {
        testWithHistory(
            "changes only the parts given, and moves a shot to another beat",
            async ({ db, beats, expectNumberOfChanges }) => {
                expect(beats).toBeDefined();
                const [, first, second] = await beatIds(db);
                const [shot] = await create(db, [
                    { beatId: first, values: lowTrack },
                ]);

                const [updated] = await transactionWithHistory(
                    db,
                    "updateCameraShots",
                    (tx) =>
                        updateCameraShotsInTransaction({
                            tx,
                            modifiedShots: [
                                {
                                    id: shot.id,
                                    beatId: second,
                                    values: {
                                        tightness: "wide",
                                        transitionLength: null,
                                    },
                                },
                            ],
                        }),
                );

                expect(updated).toEqual({
                    ...shot,
                    beatId: second,
                    tightness: "wide",
                    transitionLength: null,
                });
                expect(await getCameraShots({ db })).toEqual([updated]);
                await expectNumberOfChanges.test(db, 2);
            },
        );

        testWithHistory(
            "replaces a set's marchers, and drops them when the subject stops being a set",
            async ({ db, beats, marchers }) => {
                expect(beats).toBeDefined();
                expect(marchers).toBeDefined();
                const [, beat] = await beatIds(db);
                const [a, b, c] = await marcherIds(db);
                const [shot] = await create(db, [
                    {
                        beatId: beat,
                        values: { ...pressBox, subject: { kind: "set" } },
                        marcherIds: [a, b],
                    },
                ]);
                const update = (
                    args: Omit<
                        Parameters<
                            typeof updateCameraShotsInTransaction
                        >[0]["modifiedShots"][number],
                        "id"
                    >,
                ) =>
                    transactionWithHistory(db, "updateCameraShots", (tx) =>
                        updateCameraShotsInTransaction({
                            tx,
                            modifiedShots: [{ id: shot.id, ...args }],
                        }),
                    );

                const [swapped] = await update({ marcherIds: [b, c] });
                expect(swapped.marcherIds).toEqual([b, c]);

                // A change to something else leaves the set alone
                const [tighter] = await update({
                    values: { tightness: "tight" },
                });
                expect(tighter.marcherIds).toEqual([b, c]);

                const [band] = await update({
                    values: { subject: { kind: "band" } },
                });
                expect(band.marcherIds).toEqual([]);
                expect(await rows(db, schema.camera_shot_marchers)).toBe(0);
            },
        );

        it("refuses a shot that doesn't exist or values that don't fit, and changes nothing", async ({
            db,
            beats,
        }) => {
            expect(beats).toBeDefined();
            const [, beat] = await beatIds(db);
            const [shot] = await create(db, [
                { beatId: beat, values: pressBox },
            ]);
            const update = (
                modifiedShots: Parameters<
                    typeof updateCameraShotsInTransaction
                >[0]["modifiedShots"],
            ) =>
                transactionWithHistory(db, "updateCameraShots", (tx) =>
                    updateCameraShotsInTransaction({ tx, modifiedShots }),
                );
            await expect(
                update([
                    { id: shot.id, values: { tightness: "wide" } },
                    { id: shot.id + 100, values: { tightness: "wide" } },
                ]),
            ).rejects.toThrow();
            await expect(
                update([
                    {
                        id: shot.id,
                        values: {
                            move: "barrelRoll",
                        } as unknown as CameraShotValuesInput,
                    },
                ]),
            ).rejects.toThrow();
            expect(await getCameraShots({ db })).toEqual([shot]);
        });
    });

    describe("deleteCameraShotsInTransaction", () => {
        testWithHistory(
            "removes the shots and their sets' marchers",
            async ({ db, beats, marchers, expectNumberOfChanges }) => {
                expect(beats).toBeDefined();
                expect(marchers).toBeDefined();
                const [, beat] = await beatIds(db);
                const [a, b] = await marcherIds(db);
                const [set, kept] = await create(db, [
                    {
                        beatId: beat,
                        values: { ...pressBox, subject: { kind: "set" } },
                        marcherIds: [a, b],
                    },
                    { beatId: beat, values: lowTrack },
                ]);

                await transactionWithHistory(db, "deleteCameraShots", (tx) =>
                    deleteCameraShotsInTransaction({
                        tx,
                        shotIds: new Set([set.id]),
                    }),
                );

                expect(await getCameraShots({ db })).toEqual([kept]);
                expect(await rows(db, schema.camera_shot_marchers)).toBe(0);
                await expectNumberOfChanges.test(db, 2);
            },
        );
    });

    describe("replaceCameraTrack", () => {
        testWithHistory(
            "swaps the whole track in one undo step",
            async ({ db, beats, marchers, expectNumberOfChanges }) => {
                expect(beats).toBeDefined();
                expect(marchers).toBeDefined();
                const [, first, second, third] = await beatIds(db);
                const [a, b] = await marcherIds(db);
                const before = await replaceCameraTrack({
                    db,
                    newShots: [
                        {
                            beatId: first,
                            values: { ...pressBox, subject: { kind: "set" } },
                            marcherIds: [a, b],
                        },
                        { beatId: second, values: lowTrack },
                    ],
                });

                const after = await replaceCameraTrack({
                    db,
                    newShots: [{ beatId: third, values: pressBox }],
                });

                expect(await getCameraShots({ db })).toEqual(after);
                expect(after).toHaveLength(1);
                expect(before).toHaveLength(2);
                await expectNumberOfChanges.test(db, 2);
            },
        );

        it("undoes back to the track before, sets included, and redoes", async ({
            db,
            beats,
            marchers,
        }) => {
            expect(beats).toBeDefined();
            expect(marchers).toBeDefined();
            const [, first, second, third] = await beatIds(db);
            const [a, b] = await marcherIds(db);
            const before = await replaceCameraTrack({
                db,
                newShots: [
                    {
                        beatId: first,
                        values: { ...pressBox, subject: { kind: "set" } },
                        marcherIds: [a, b],
                    },
                    { beatId: second, values: lowTrack },
                ],
            });
            const after = await replaceCameraTrack({
                db,
                newShots: [{ beatId: third, values: pressBox }],
            });

            await performUndo(db);
            expect(await getCameraShots({ db })).toEqual(before);

            await performUndo(db);
            expect(await getCameraShots({ db })).toEqual([]);
            expect(await rows(db, schema.camera_shot_marchers)).toBe(0);

            await performRedo(db);
            expect(await getCameraShots({ db })).toEqual(before);

            await performRedo(db);
            expect(await getCameraShots({ db })).toEqual(after);
        });

        it("keeps the track it had when the new one is refused", async ({
            db,
            beats,
        }) => {
            expect(beats).toBeDefined();
            const [, beat] = await beatIds(db);
            const before = await replaceCameraTrack({
                db,
                newShots: [{ beatId: beat, values: pressBox }],
            });
            await expect(
                replaceCameraTrack({
                    db,
                    newShots: [
                        {
                            beatId: beat,
                            values: { ...pressBox, rig: "builtin:blimp" },
                        },
                    ],
                }),
            ).rejects.toThrow();
            expect(await getCameraShots({ db })).toEqual(before);
        });

        it("clears the track when given no shots", async ({ db, beats }) => {
            expect(beats).toBeDefined();
            const [, beat] = await beatIds(db);
            await replaceCameraTrack({
                db,
                newShots: [{ beatId: beat, values: pressBox }],
            });
            expect(await replaceCameraTrack({ db, newShots: [] })).toEqual([]);
            expect(await getCameraShots({ db })).toEqual([]);
        });
    });

    describe("when marchers go", () => {
        it("takes a deleted marcher out of a set, and undo puts them back", async ({
            db,
            beats,
            marchers,
        }) => {
            expect(beats).toBeDefined();
            expect(marchers).toBeDefined();
            const [, beat] = await beatIds(db);
            const [a, b, c] = await marcherIds(db);
            const [shot] = await create(db, [
                {
                    beatId: beat,
                    values: { ...pressBox, subject: { kind: "set" } },
                    marcherIds: [a, b, c],
                },
            ]);

            await deleteMarchers({ db, marcherIds: new Set([b]) });
            expect(await getCameraShots({ db })).toEqual([
                { ...shot, marcherIds: [a, c] },
            ]);

            await performUndo(db);
            expect(await getCameraShots({ db })).toEqual([shot]);
        });
    });

    describe("presets", () => {
        const createPreset = (db: DbConnection) =>
            transactionWithHistory(db, "createCameraPresets", (tx) =>
                createCameraPresetsInTransaction({
                    tx,
                    newPresets: [
                        {
                            name: "  Low and close  ",
                            preset: {
                                rig: "builtin:lowSideline",
                                tightness: "tight",
                            },
                        },
                    ],
                }),
            );

        testWithHistory(
            "are created, renamed and changed",
            async ({ db, expectNumberOfChanges }) => {
                const [preset] = await createPreset(db);
                expect(preset).toMatchObject({
                    name: "Low and close",
                    preset: { rig: "builtin:lowSideline", tightness: "tight" },
                });
                expect(await getCameraPresets({ db })).toEqual([preset]);

                await transactionWithHistory(db, "updateCameraPresets", (tx) =>
                    updateCameraPresetsInTransaction({
                        tx,
                        modifiedPresets: [
                            {
                                id: preset.id,
                                name: "Low",
                                preset: { move: "drift" },
                            },
                        ],
                    }),
                );
                expect(await getCameraPresets({ db })).toEqual([
                    { id: preset.id, name: "Low", preset: { move: "drift" } },
                ]);
                await expectNumberOfChanges.test(db, 2);
            },
        );

        it("are removed, and undo brings one back", async ({ db }) => {
            const [preset] = await createPreset(db);
            await transactionWithHistory(db, "deleteCameraPresets", (tx) =>
                deleteCameraPresetsInTransaction({
                    tx,
                    presetIds: new Set([preset.id]),
                }),
            );
            expect(await getCameraPresets({ db })).toEqual([]);

            await performUndo(db);
            expect(await getCameraPresets({ db })).toEqual([preset]);
        });

        it("refuses a preset with no name or with parts the Director doesn't know", async ({
            db,
        }) => {
            const createPresets = (
                newPresets: Parameters<
                    typeof createCameraPresetsInTransaction
                >[0]["newPresets"],
            ) =>
                transactionWithHistory(db, "createCameraPresets", (tx) =>
                    createCameraPresetsInTransaction({ tx, newPresets }),
                );
            await expect(
                createPresets([{ name: "  ", preset: {} }]),
            ).rejects.toThrow();
            await expect(
                createPresets([
                    {
                        name: "Spin",
                        preset: { move: "spin" } as unknown as Record<
                            string,
                            never
                        >,
                    },
                ]),
            ).rejects.toThrow();
            expect(await rows(db, schema.camera_presets)).toBe(0);
        });
    });

    it("leaves a shot on a beat's row when the row is read back by id", async ({
        db,
        beats,
    }) => {
        expect(beats).toBeDefined();
        const [, beat] = await beatIds(db);
        const [shot] = await create(db, [{ beatId: beat, values: pressBox }]);
        const row = await db
            .select()
            .from(schema.camera_shots)
            .where(eq(schema.camera_shots.id, shot.id))
            .get();
        expect(row).toMatchObject({
            beat_id: beat,
            rig: "builtin:pressBox",
            rig_settings_json: "{}",
            subject_json: '{"kind":"band"}',
            move_settings_json: "{}",
            transition_length: null,
        });
    });
});
