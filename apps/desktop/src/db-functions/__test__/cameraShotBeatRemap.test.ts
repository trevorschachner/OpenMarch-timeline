import { describe, expect } from "vitest";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { performUndo } from "../history";
import { deleteBeats, deleteBeatsInTransaction } from "../beat";
import {
    getCameraShots,
    replaceCameraTrack,
    type NewCameraShotArgs,
} from "../cameraShots";
import { remapItemChangesOntoReplacementBeatsInTransaction } from "../itemBeatRemap";
import { dropUndoTriggers } from "../historyTriggers";

/*
 * A camera shot says what the camera does from its count on, and `camera_shots.beat_id` cascades.
 * These check that deleting counts, or replacing them all, moves the shots first (ADR 0015), by
 * the rules item Outline changes follow, with the whole track as one key.
 */

/** A shot on `beatId`, told apart afterwards by its notes. */
const shot = (beatId: number, notes: string): NewCameraShotArgs => ({
    beatId,
    values: {
        rig: "builtin:pressBox",
        subject: { kind: "band" },
        tightness: "medium",
        move: "hold",
        transition: "cut",
        notes,
    },
});

/** Each shot's beat and notes, in beat then id order. */
const track = async (db: DbConnection) =>
    (await getCameraShots({ db }))
        .sort((a, b) => a.beatId - b.beatId || a.id - b.id)
        .map((s) => [s.beatId, s.notes]);

const lastBeatIds = async (db: DbConnection, n: number) =>
    (
        await db
            .select({ id: schema.beats.id })
            .from(schema.beats)
            .orderBy(schema.beats.position)
            .all()
    )
        .map((b) => b.id)
        .slice(-n);

describeDbTests("camera shots when counts change", (it) => {
    describe("deleting counts", () => {
        it("moves the last shot on the deleted counts to the next count, and drops the earlier ones", async ({
            db,
            beats,
        }) => {
            expect(beats).toBeDefined();
            await replaceCameraTrack({
                db,
                newShots: [
                    shot(2, "before"),
                    shot(4, "first deleted"),
                    shot(5, "last deleted"),
                    shot(9, "after"),
                ],
            });

            await deleteBeats({ db, beatIds: new Set([4, 5, 6]) });

            expect(await track(db)).toEqual([
                [2, "before"],
                [7, "last deleted"],
                [9, "after"],
            ]);
        });

        it("lets a shot already on the next count win", async ({
            db,
            beats,
        }) => {
            expect(beats).toBeDefined();
            await replaceCameraTrack({
                db,
                newShots: [shot(4, "deleted"), shot(6, "already there")],
            });

            await deleteBeats({ db, beatIds: new Set([4, 5]) });

            expect(await track(db)).toEqual([[6, "already there"]]);
        });

        it("keeps the newer of two shots on one deleted count", async ({
            db,
            beats,
        }) => {
            expect(beats).toBeDefined();
            await replaceCameraTrack({
                db,
                newShots: [shot(4, "older"), shot(4, "newer")],
            });

            await deleteBeats({ db, beatIds: new Set([4]) });

            expect(await track(db)).toEqual([[5, "newer"]]);
        });

        it("lets shots on the show's last counts go with them", async ({
            db,
            beats,
        }) => {
            expect(beats).toBeDefined();
            const [secondLast, last] = await lastBeatIds(db, 2);
            await replaceCameraTrack({
                db,
                newShots: [shot(2, "kept"), shot(secondLast, "at the end")],
            });

            await deleteBeats({ db, beatIds: new Set([secondLast, last]) });

            expect(await track(db)).toEqual([[2, "kept"]]);
        });

        it("brings the counts and the shots back with one undo", async ({
            db,
            beats,
        }) => {
            expect(beats).toBeDefined();
            await replaceCameraTrack({
                db,
                newShots: [
                    shot(4, "first deleted"),
                    shot(5, "last deleted"),
                    shot(7, "already there"),
                ],
            });
            const before = await track(db);

            await deleteBeats({ db, beatIds: new Set([4, 5, 6]) });
            expect(await track(db)).toEqual([[7, "already there"]]);

            await performUndo(db);
            expect(await track(db)).toEqual(before);
        });

        it("deletes counts as before in a file without the camera tables", async ({
            db,
            beats,
        }) => {
            expect(beats).toBeDefined();
            // A file from before migration 0019, until it is migrated
            for (const table of [
                "camera_shot_marchers",
                "camera_shots",
                "camera_presets",
            ]) {
                await dropUndoTriggers(db, table);
                await db.run(`DROP TABLE ${table}`);
            }

            const deleted = await deleteBeats({ db, beatIds: new Set([4, 5]) });

            expect(deleted.map((b) => b.id).sort()).toEqual([4, 5]);
        });
    });

    describe("replacing every count", () => {
        it("lands each shot on the surviving count nearest its time", async ({
            db,
            beats,
        }) => {
            expect(beats).toBeDefined();
            await replaceCameraTrack({
                db,
                newShots: [
                    shot(2, "at 0 s"),
                    shot(3, "at 0.5 s"),
                    shot(5, "at 1 s"),
                    shot(6, "already there"),
                ],
            });

            await db.transaction(async (tx) => {
                const beatIds = new Set([2, 3, 5]);
                await remapItemChangesOntoReplacementBeatsInTransaction({
                    tx,
                    beatIds,
                });
                await deleteBeatsInTransaction({ tx, beatIds });
            });

            // Old counts 2, 3, 5 at 0, 0.5 and 1 s; the survivors 1, 4, 6 are at the same times,
            // and 6 keeps the shot it had
            expect(await track(db)).toEqual([
                [1, "at 0 s"],
                [4, "at 0.5 s"],
                [6, "already there"],
            ]);
        });
    });
});
