import { afterEach, beforeEach, describe, expect, it as plainIt } from "vitest";
import {
    act,
    renderHook,
    waitFor as waitForDefault,
} from "@testing-library/react";
import { useQueryClient } from "@tanstack/react-query";
import { lt } from "drizzle-orm";
import { cameraAt, type CinemaContext, type CinemaShot } from "@openmarch/core";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    replaceCameraTrack,
    type NewCameraShotArgs,
} from "@/db-functions/cameraShots";
import { performHistoryAction } from "@/db-functions/history";
import { invalidateCameraTrack } from "@/hooks/queries/useCameraShots";
import { safelyInvalidateQueries } from "@/hooks/queries/utils";
import type { KitResult } from "@/view3d/core/types";
import type { ViewCamera } from "@/view3d/core/cameraList";
import { useCameraStore } from "../../camera/cameraStore";
import { SEAT_FOV_DEG } from "../../camera/rigMath";
import { useView3dSceneStore } from "../../sceneStore";
import { directedPose, useDirectorStore } from "../directorStore";
import {
    _directorTrack,
    _trackSources,
    useDirectorTrack,
} from "../storedTrack";

/** The first read of a test database can take over the default second. */
const waitFor = (assertion: () => void) =>
    waitForDefault(assertion, { timeout: 5000 });

const ctx: CinemaContext = {
    footprint: { minX: -54.86, maxX: 54.86, minZ: -48.77, maxZ: 0 },
    stepMeters: 0.5715,
    aspect: 16 / 9,
    subjectPoints: () => [
        { x: -10, z: -15 },
        { x: 10, z: -25 },
    ],
};

const shot = (
    beatId: number,
    values: Partial<NewCameraShotArgs["values"]> = {},
): NewCameraShotArgs => ({
    beatId,
    values: {
        rig: "builtin:pressBox",
        subject: { kind: "band" },
        tightness: "medium",
        move: "hold",
        transition: "cut",
        ...values,
    },
});

const endZoneSeat: ViewCamera = {
    id: "endZone",
    labelKey: "view3d.camera.endZone",
    kind: "seat",
    position: [-70, 12, -24],
    target: [0, 0, -24],
};
const savedView: ViewCamera = {
    id: "view1",
    labelKey: "",
    name: "Drum major",
    kind: "saved",
    position: [0, 3, 8],
    target: [0, 1.5, 0],
    fovDeg: 35,
};

describe("_directorTrack", () => {
    const demo = (): CinemaShot[] => [
        {
            id: "demo-0-box",
            startMs: 0,
            rig: { kind: "builtin", id: "pressBox" },
            subject: { kind: "band" },
            tightness: "medium",
            move: "hold",
            transition: "cut",
        },
    ];
    const stored: CinemaShot[] = [{ ...demo()[0], id: "12" }];

    plainIt("waits while the stored track loads", () => {
        expect(_directorTrack(null, demo)).toBeNull();
    });

    plainIt("plays the show's own shots when it has any", () => {
        expect(_directorTrack(stored, demo)).toEqual(stored);
    });

    plainIt("plays the demo track for a show with no shots", () => {
        expect(_directorTrack([], demo)).toEqual(demo());
    });
});

describe("_trackSources", () => {
    const sources = _trackSources({
        beats: [
            { id: 0, index: 0 },
            { id: 7, index: 1 },
            { id: 3, index: 2 },
        ],
        timeAtBeat: (count) => count * 0.5,
        kitId: "college",
        kitCameras: [endZoneSeat],
        listedCameras: [endZoneSeat, savedView],
        presets: [
            { id: 4, name: "Low", preset: { rig: "builtin:lowSideline" } },
            { id: 5, name: "Tight", preset: { tightness: "tight" } },
        ],
    });

    plainIt("counts a beat by its place in the show, not its id", () => {
        expect(sources.countOfBeat(7)).toBe(1);
        expect(sources.countOfBeat(3)).toBe(2);
        expect(sources.countOfBeat(99)).toBeUndefined();
        expect(sources.countToMs(2)).toBe(1000);
    });

    plainIt("finds a venue camera and a saved view where they are now", () => {
        expect(sources.currentVenue).toBe("college");
        expect(sources.livePose({ kind: "kit", id: "endZone" })).toEqual({
            position: endZoneSeat.position,
            target: endZoneSeat.target,
            fovDeg: SEAT_FOV_DEG,
        });
        expect(sources.livePose({ kind: "view", id: "view1" })).toEqual({
            position: savedView.position,
            target: savedView.target,
            fovDeg: 35,
        });
        // A venue camera isn't a saved view, and the other way round
        expect(sources.livePose({ kind: "view", id: "endZone" })).toBeNull();
        expect(sources.livePose({ kind: "kit", id: "view1" })).toBeNull();
    });

    plainIt("gives a preset's rig when the preset names one", () => {
        expect(sources.presetRig(4)).toBe("builtin:lowSideline");
        expect(sources.presetRig(5)).toBeUndefined();
        expect(sources.presetRig(6)).toBeUndefined();
    });
});

/** Show time of a beat in milliseconds, from the stored beat lengths. */
const msOfBeat = async (db: DbConnection, beatId: number) => {
    const beat = await db.query.beats.findFirst({
        where: (b, { eq }) => eq(b.id, beatId),
    });
    const earlier = await db
        .select({ duration: schema.beats.duration })
        .from(schema.beats)
        .where(lt(schema.beats.position, beat!.position))
        .all();
    return earlier.reduce((sum, b) => sum + b.duration, 0) * 1000;
};

describeDbTests("the Director's track", (it) => {
    beforeEach(() => {
        useDirectorStore.setState({ directing: false, track: [] });
        useCameraStore.setState({
            activeCameraId: null,
            pickMode: false,
            _request: null,
        });
        useView3dSceneStore.setState({
            kit: { cameras: [endZoneSeat] } as unknown as KitResult,
            kitId: "college",
            cameras: [endZoneSeat, savedView],
        });
    });
    afterEach(() => {
        useDirectorStore.setState({ directing: false, track: [] });
        useView3dSceneStore.setState({ kit: null, kitId: null, cameras: [] });
    });

    const direct = (wrapper: Parameters<typeof renderHook>[1]["wrapper"]) => {
        const { result } = renderHook(
            () => {
                useDirectorTrack();
                return useQueryClient();
            },
            { wrapper },
        );
        act(() => useDirectorStore.getState().setDirecting(true));
        return result;
    };
    const trackIds = () => useDirectorStore.getState().track.map((s) => s.id);

    it("is the demo track while the show has no shots", async ({
        wrapper,
        db,
        beats,
    }) => {
        expect(db).toBeDefined();
        expect(beats).toBeDefined();
        direct(wrapper);
        await waitFor(() => expect(trackIds().length).toBeGreaterThan(1));
        expect(trackIds().every((id) => id.startsWith("demo-"))).toBe(true);
        expect(directedPose(0, ctx)).not.toBeNull();
    });

    it("is the show's stored shots, on their counts' times", async ({
        wrapper,
        db,
        beats,
    }) => {
        expect(beats).toBeDefined();
        const stored = await replaceCameraTrack({
            db,
            newShots: [
                shot(1),
                shot(9, {
                    rig: "builtin:topDown",
                    transition: "smooth",
                    transitionLength: 2,
                }),
                shot(17, { rig: "builtin:endZone" }),
            ],
        });
        direct(wrapper);

        await waitFor(() =>
            expect(trackIds()).toEqual(stored.map((s) => String(s.id))),
        );
        const { track } = useDirectorStore.getState();
        expect(track.map((s) => s.startMs)).toEqual(
            await Promise.all([1, 9, 17].map((id) => msOfBeat(db, id))),
        );
        expect(track[1].transitionMs).toBe(
            (await msOfBeat(db, 11)) - (await msOfBeat(db, 9)),
        );

        // What the rig draws each frame: the stored shot that is on
        const at = (ms: number) => cameraAt(ms, track, ctx);
        expect(at(track[0].startMs).shotId).toBe(String(stored[0].id));
        expect(at(track[1].startMs).inTransition).toBe(true);
        expect(at(track[2].startMs - 1).shotId).toBe(String(stored[1].id));
        expect(at(track[2].startMs).shotId).toBe(String(stored[2].id));
        expect(directedPose(track[2].startMs, ctx)).toEqual(
            at(track[2].startMs).pose,
        );
    });

    it("follows an edit, an undo, and going back to no shots", async ({
        wrapper,
        db,
        beats,
    }) => {
        expect(beats).toBeDefined();
        const result = direct(wrapper);
        await waitFor(() => expect(trackIds()[0]).toMatch(/^demo-/));

        // The editor writes, then invalidates; the relay brings that to the window
        const first = await replaceCameraTrack({ db, newShots: [shot(5)] });
        await act(() => invalidateCameraTrack(result.current));
        await waitFor(() => expect(trackIds()).toEqual([String(first[0].id)]));

        const second = await replaceCameraTrack({
            db,
            newShots: [shot(3), shot(8)],
        });
        await act(() => invalidateCameraTrack(result.current));
        await waitFor(() =>
            expect(trackIds()).toEqual(second.map((s) => String(s.id))),
        );

        const undone = await performHistoryAction("undo", db);
        await act(() =>
            safelyInvalidateQueries(
                undone.queriesToInvalidate!,
                result.current,
            ),
        );
        await waitFor(() => expect(trackIds()).toEqual([String(first[0].id)]));

        await replaceCameraTrack({ db, newShots: [] });
        await act(() => invalidateCameraTrack(result.current));
        await waitFor(() => expect(trackIds()[0]).toMatch(/^demo-/));
    });

    it("plays a venue camera and a saved view from where they are, and from the stored pose once they are gone", async ({
        wrapper,
        db,
        beats,
    }) => {
        expect(beats).toBeDefined();
        const storedPose = {
            position: [1, 2, 3] as [number, number, number],
            target: [0, 0, -10] as [number, number, number],
            fovDeg: 50,
        };
        await replaceCameraTrack({
            db,
            newShots: [
                shot(1, {
                    rig: "kit:endZone",
                    rigSettings: { pose: storedPose, venue: "college" },
                }),
                shot(5, {
                    rig: "view:view1",
                    rigSettings: { pose: storedPose, venue: "college" },
                }),
            ],
        });
        direct(wrapper);
        await waitFor(() => expect(trackIds()).toHaveLength(2));
        expect(useDirectorStore.getState().track.map((s) => s.rig)).toEqual([
            {
                kind: "pose",
                pose: {
                    position: endZoneSeat.position,
                    target: endZoneSeat.target,
                    fovDeg: SEAT_FOV_DEG,
                },
            },
            {
                kind: "pose",
                pose: {
                    position: savedView.position,
                    target: savedView.target,
                    fovDeg: 35,
                },
            },
        ]);

        // The show moves to another venue: its cameras are other cameras
        act(() =>
            useView3dSceneStore.setState({
                kit: { cameras: [] } as unknown as KitResult,
                kitId: "gym",
                cameras: [],
            }),
        );
        await waitFor(() =>
            expect(useDirectorStore.getState().track.map((s) => s.rig)).toEqual(
                [
                    { kind: "pose", pose: storedPose },
                    { kind: "pose", pose: storedPose },
                ],
            ),
        );
    });

    it("leaves the track alone while the Director is off", async ({
        wrapper,
        db,
        beats,
    }) => {
        expect(beats).toBeDefined();
        await replaceCameraTrack({ db, newShots: [shot(5)] });
        renderHook(() => useDirectorTrack(), { wrapper });
        await new Promise((r) => setTimeout(r, 50));
        expect(trackIds()).toEqual([]);
    });
});
