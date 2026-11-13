import { describe, expect, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { describeDbTests } from "@/test/base";
import {
    getCameraShots,
    replaceCameraTrack,
    type NewCameraShotArgs,
} from "@/db-functions/cameraShots";
import { performHistoryAction } from "@/db-functions/history";
import { relayInvalidations } from "@/view3d/sync/useView3dPublisher";
import { safelyInvalidateQueries, tableNamesToQueryKeys } from "../utils";
import {
    cameraPresetKeys,
    cameraPresetsQueryOptions,
    cameraShotKeys,
    cameraShotsQueryOptions,
    invalidateCameraTrack,
} from "../useCameraShots";

const flushMicrotasks = () => new Promise<void>((r) => queueMicrotask(r));

const shot = (beatId: number, marcherIds?: number[]): NewCameraShotArgs => ({
    beatId,
    values: {
        rig: "builtin:pressBox",
        subject: marcherIds ? { kind: "set" } : { kind: "band" },
        tightness: "medium",
        move: "hold",
        transition: "cut",
    },
    marcherIds,
});

describeDbTests("the camera track queries", (it) => {
    describe("keys", () => {
        it("are the table names, so undo and redo invalidate them", () => {
            expect(cameraShotKeys.all()).toEqual(["camera_shots"]);
            expect(cameraPresetKeys.all()).toEqual(["camera_presets"]);
            expect(cameraShotsQueryOptions().queryKey).toEqual([
                "camera_shots",
            ]);
            expect(cameraPresetsQueryOptions().queryKey).toEqual([
                "camera_presets",
            ]);
        });

        it("send a set's marchers to the shots query, which reads them", () => {
            expect(
                tableNamesToQueryKeys(new Set(["camera_shot_marchers"])),
            ).toEqual([["camera_shots"]]);
            expect(
                tableNamesToQueryKeys(
                    new Set(["camera_shots", "camera_presets"]),
                ),
            ).toEqual([["camera_shots"], ["camera_presets"]]);
        });
    });

    describe("the shots query", () => {
        it("reads the stored track, and again after it is invalidated", async ({
            db,
            beats,
        }) => {
            expect(beats).toBeDefined();
            const qc = new QueryClient();
            expect(await qc.fetchQuery(cameraShotsQueryOptions())).toEqual([]);

            const stored = await replaceCameraTrack({
                db,
                newShots: [shot(2), shot(6)],
            });
            await invalidateCameraTrack(qc);

            expect(await qc.fetchQuery(cameraShotsQueryOptions())).toEqual(
                stored,
            );
        });

        it("is refreshed by the keys an undo names, a set's marchers included", async ({
            db,
            beats,
            marchers,
        }) => {
            expect(beats).toBeDefined();
            const [a, b] = marchers.expectedMarchers.map((m) => m.id);
            const qc = new QueryClient();
            vi.spyOn(console, "warn").mockImplementation(() => {});
            const before = await replaceCameraTrack({
                db,
                newShots: [shot(2, [a, b])],
            });
            await replaceCameraTrack({ db, newShots: [shot(6)] });
            await qc.fetchQuery(cameraShotsQueryOptions());

            const undone = await performHistoryAction("undo", db);
            expect([...undone.tableNames].sort()).toEqual([
                "camera_shot_marchers",
                "camera_shots",
            ]);
            await safelyInvalidateQueries(undone.queriesToInvalidate!, qc);

            expect(await getCameraShots({ db })).toEqual(before);
            expect(await qc.fetchQuery(cameraShotsQueryOptions())).toEqual(
                before,
            );
        });
    });

    describe("the relay to the 3D View", () => {
        it("forwards the camera track's key when it is invalidated", async () => {
            const qc = new QueryClient();
            const send = vi.fn();
            const restore = relayInvalidations(qc, send);

            void invalidateCameraTrack(qc);
            await flushMicrotasks();

            expect(send).toHaveBeenCalledWith([["camera_shots"]]);
            restore();
        });

        it("forwards what an undo of a set invalidates as the shots key, once", async () => {
            const qc = new QueryClient();
            const send = vi.fn();
            const restore = relayInvalidations(qc, send);
            vi.spyOn(console, "warn").mockImplementation(() => {});

            for (const queryKey of tableNamesToQueryKeys(
                new Set(["camera_shots", "camera_shot_marchers"]),
            ))
                void qc.invalidateQueries({ queryKey });
            await flushMicrotasks();

            expect(send).toHaveBeenCalledTimes(1);
            expect(send).toHaveBeenCalledWith([["camera_shots"]]);
            restore();
        });
    });
});
