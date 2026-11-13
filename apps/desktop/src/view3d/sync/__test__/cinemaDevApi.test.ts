import { expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { BUILTIN_PRESETS } from "@openmarch/core";
import { describeDbTests, schema } from "@/test/base";
import { getCameraShots } from "@/db-functions/cameraShots";
import { performUndo } from "@/db-functions/history";
import { parseStoredRig } from "@/view3d/core/cameraTrack";
import { DEMO_SHOT_COUNTS } from "@/view3d/window/cinema/demoTrack";
import { createCinemaDevApi, useCinemaDevApi } from "../cinemaDevApi";

describeDbTests("the camera track dev helper", (it) => {
    it("stores a built-in shot every 16 counts, as one undo step", async ({
        db,
        beats,
    }) => {
        expect(beats).toBeDefined();
        const afterWrite = vi.fn();
        const api = createCinemaDevApi(db, afterWrite);
        const showBeats = await db
            .select({ id: schema.beats.id })
            .from(schema.beats)
            .orderBy(schema.beats.position)
            .all();

        const stored = await api.seedDemoTrack();

        expect(stored).toHaveLength(
            Math.ceil(showBeats.length / DEMO_SHOT_COUNTS),
        );
        expect(stored.map((s) => s.beatId)).toEqual(
            stored.map((_, i) => showBeats[i * DEMO_SHOT_COUNTS].id),
        );
        expect(parseStoredRig(stored[0].rig)).toEqual(
            BUILTIN_PRESETS[0].shot.rig,
        );
        expect(await api.shots()).toEqual(stored);
        expect(afterWrite).toHaveBeenCalledTimes(1);

        await performUndo(db);
        expect(await getCameraShots({ db })).toEqual([]);
    });

    it("replaces a track that is already stored, and clears it", async ({
        db,
        beats,
    }) => {
        expect(beats).toBeDefined();
        const api = createCinemaDevApi(db, () => {});
        const first = await api.seedDemoTrack();
        const second = await api.seedDemoTrack();
        expect(second).toHaveLength(first.length);
        expect(await api.shots()).toEqual(second);

        await api.clearTrack();
        expect(await api.shots()).toEqual([]);
    });

    it("is on the window only while enabled", ({ wrapper, db }) => {
        expect(window.openmarchCinema).toBeUndefined();
        const off = renderHook(() => useCinemaDevApi(false, db), { wrapper });
        expect(window.openmarchCinema).toBeUndefined();
        off.unmount();

        const on = renderHook(() => useCinemaDevApi(true, db), { wrapper });
        expect(window.openmarchCinema).toBeDefined();
        on.unmount();
        expect(window.openmarchCinema).toBeUndefined();
    });
});
