import { describe, expect } from "vitest";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { getTestWithHistory } from "@/test/history";
import { performRedo, performUndo } from "../history";
import {
    createCameraPreset,
    deleteCameraPresets,
    deleteCameraShots,
    getCameraPresets,
    getCameraShots,
    putCameraShot,
    updateCameraShots,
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
    subject: { kind: "set" },
    tightness: "tight",
    move: "track",
    moveSettings: { meters: 30 },
    transition: "smooth",
    transitionLength: 2,
    notes: "Brass hit the front",
};

// The Cinematics workspace's edits: each is one undo step
describeDbTests("camera track edits", (it) => {
    const testWithHistory = getTestWithHistory(it, [
        schema.camera_shots,
        schema.camera_shot_marchers,
        schema.camera_presets,
    ]);

    describe("putCameraShot", () => {
        testWithHistory(
            "adds a shot on a free count, as one undo step",
            async ({ db, beats, expectNumberOfChanges }) => {
                expect(beats).toBeDefined();
                const [, first] = await beatIds(db);

                const shot = await putCameraShot({
                    db,
                    shot: { beatId: first!, values: pressBox },
                });

                expect(shot).toMatchObject({
                    beatId: first,
                    rig: pressBox.rig,
                });
                expect(await getCameraShots({ db })).toEqual([shot]);
                await expectNumberOfChanges.test(db, 1);
            },
        );

        testWithHistory(
            "replaces the shot on a taken count instead of making a second",
            async ({ db, beats, marchers }) => {
                expect(beats).toBeDefined();
                expect(marchers).toBeDefined();
                const [, first] = await beatIds(db);
                const [a, b] = await marcherIds(db);
                const old = await putCameraShot({
                    db,
                    shot: {
                        beatId: first!,
                        values: lowTrack,
                        marcherIds: [a!, b!],
                    },
                });

                const replaced = await putCameraShot({
                    db,
                    shot: { beatId: first!, values: pressBox },
                });

                // The same row, with nothing of the old shot left on it
                expect(replaced).toEqual({
                    id: old.id,
                    beatId: first,
                    marcherIds: [],
                    rig: "builtin:pressBox",
                    rigSettings: {},
                    subject: { kind: "band" },
                    tightness: "medium",
                    move: "hold",
                    moveSettings: {},
                    transition: "cut",
                    transitionLength: null,
                    notes: null,
                });
                expect(await getCameraShots({ db })).toHaveLength(1);

                await performUndo(db);
                expect(await getCameraShots({ db })).toEqual([old]);
            },
        );

        it("refuses values that don't fit the format, and writes nothing", async ({
            db,
            beats,
        }) => {
            expect(beats).toBeDefined();
            const [, first] = await beatIds(db);
            await expect(
                putCameraShot({
                    db,
                    shot: {
                        beatId: first!,
                        values: { ...pressBox, rig: "builtin:blimp" },
                    },
                }),
            ).rejects.toThrow();
            expect(await getCameraShots({ db })).toEqual([]);
        });
    });

    describe("updateCameraShots", () => {
        testWithHistory(
            "moves a cut to another count in one undo step",
            async ({ db, beats, expectNumberOfChanges }) => {
                expect(beats).toBeDefined();
                const [, first, , later] = await beatIds(db);
                const shot = await putCameraShot({
                    db,
                    shot: { beatId: first!, values: pressBox },
                });

                const [moved] = await updateCameraShots({
                    db,
                    modifiedShots: [{ id: shot.id, beatId: later! }],
                });

                expect(moved).toEqual({ ...shot, beatId: later });
                await expectNumberOfChanges.test(db, 2);
                await performUndo(db);
                expect(await getCameraShots({ db })).toEqual([shot]);
                await performRedo(db);
                expect(await getCameraShots({ db })).toEqual([moved]);
            },
        );

        it("changes one field and keeps the rest", async ({ db, beats }) => {
            expect(beats).toBeDefined();
            const [, first] = await beatIds(db);
            const shot = await putCameraShot({
                db,
                shot: { beatId: first!, values: lowTrack },
            });

            const [changed] = await updateCameraShots({
                db,
                modifiedShots: [
                    { id: shot.id, values: { tightness: "closeUp" } },
                ],
            });

            expect(changed).toEqual({ ...shot, tightness: "closeUp" });
        });

        it("sets a hand-picked subject's marchers, and undoes them", async ({
            db,
            beats,
            marchers,
        }) => {
            expect(beats).toBeDefined();
            expect(marchers).toBeDefined();
            const [, first] = await beatIds(db);
            const [a, b] = await marcherIds(db);
            const shot = await putCameraShot({
                db,
                shot: { beatId: first!, values: pressBox },
            });

            const [picked] = await updateCameraShots({
                db,
                modifiedShots: [
                    {
                        id: shot.id,
                        values: { subject: { kind: "set" } },
                        marcherIds: [b!, a!],
                    },
                ],
            });

            expect(picked).toMatchObject({
                subject: { kind: "set" },
                marcherIds: [a, b],
            });
            await performUndo(db);
            expect(await getCameraShots({ db })).toEqual([shot]);
        });
    });

    describe("deleteCameraShots", () => {
        it("removes a shot, and undo brings it back with its marchers", async ({
            db,
            beats,
            marchers,
        }) => {
            expect(beats).toBeDefined();
            expect(marchers).toBeDefined();
            const [, first] = await beatIds(db);
            const [a] = await marcherIds(db);
            const shot = await putCameraShot({
                db,
                shot: { beatId: first!, values: lowTrack, marcherIds: [a!] },
            });

            await deleteCameraShots({ db, shotIds: new Set([shot.id]) });
            expect(await getCameraShots({ db })).toEqual([]);

            await performUndo(db);
            expect(await getCameraShots({ db })).toEqual([shot]);
        });
    });

    describe("presets", () => {
        it("saves a shot as a preset and removes it, each undoable", async ({
            db,
        }) => {
            const preset = await createCameraPreset({
                db,
                newPreset: {
                    name: "  Brass push  ",
                    preset: {
                        rig: "builtin:pressBox",
                        tightness: "tight",
                        move: "pushIn",
                        transition: "smooth",
                    },
                },
            });
            expect(preset.name).toBe("Brass push");
            expect(await getCameraPresets({ db })).toEqual([preset]);

            await deleteCameraPresets({ db, presetIds: new Set([preset.id]) });
            expect(await getCameraPresets({ db })).toEqual([]);

            await performUndo(db);
            expect(await getCameraPresets({ db })).toEqual([preset]);
            await performUndo(db);
            expect(await getCameraPresets({ db })).toEqual([]);
        });
    });
});
