/**
 * The show's stored camera track, as the Director plays it (ADR 0015).
 *
 * The window reads the shots and the show's presets through its read-only
 * database proxy, and the editor's invalidations keep them current: an edit,
 * an undo, or counts being deleted all arrive on `view3d:invalidate`. The
 * shots are stored on beats, so they are placed on show time here, against
 * the same counts the clock runs on, and a tempo change moves them with the
 * music.
 *
 * A show with no shots plays the demo track.
 */
import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CameraPose, CinemaShot } from "@openmarch/core";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import {
    cameraPresetsQueryOptions,
    cameraShotsQueryOptions,
} from "@/hooks/queries/useCameraShots";
import {
    cinemaShotsFromStored,
    type StoredCameraPreset,
    type StoredCameraShot,
    type TrackSources,
} from "@/view3d/core/cameraTrack";
import type { ViewCamera } from "@/view3d/core/cameraList";
import type { CameraSeat } from "@/view3d/core/types";
import { SEAT_FOV_DEG, seatAim } from "../camera/rigMath";
import { useView3dSceneStore } from "../sceneStore";
import { demoTrack } from "./demoTrack";
import { useDirectorStore } from "./directorStore";

const NO_SHOTS: StoredCameraShot[] = [];

/** Where a camera of the menu looks from, as the menu shows it. */
function poseOfSeat(seat: CameraSeat): CameraPose {
    const { position, target } = seatAim(seat);
    return { position, target, fovDeg: seat.fovDeg ?? SEAT_FOV_DEG };
}

export interface TrackSourcesInput {
    /** The show's beats; a beat's `index` is its count. */
    beats: readonly { id: number; index: number }[];
    /** Show time of a count, in seconds. */
    timeAtBeat(count: number): number;
    /** The venue the show is in, or null before it is built. */
    kitId: string | null;
    /** The venue's own cameras. */
    kitCameras: readonly CameraSeat[];
    /** The cameras the menu lists: the show's saved views are the `saved` ones. */
    listedCameras: readonly ViewCamera[];
    presets: readonly StoredCameraPreset[];
}

/** What the stored track is read against in the window. */
export function _trackSources(input: TrackSourcesInput): TrackSources {
    const countOfBeatId = new Map(input.beats.map((b) => [b.id, b.index]));
    const rigOfPreset = new Map(input.presets.map((p) => [p.id, p.preset.rig]));
    return {
        countOfBeat: (beatId) => countOfBeatId.get(beatId),
        countToMs: (count) => input.timeAtBeat(count) * 1000,
        currentVenue: input.kitId,
        livePose: ({ kind, id }) => {
            const seat =
                kind === "kit"
                    ? input.kitCameras.find((camera) => camera.id === id)
                    : input.listedCameras.find(
                          (camera) =>
                              camera.kind === "saved" && camera.id === id,
                      );
            return seat ? poseOfSeat(seat) : null;
        },
        presetRig: (presetId) => rigOfPreset.get(presetId),
    };
}

/**
 * The track the Director plays: the show's own shots when it has any,
 * otherwise the demo track. Null while the stored track is still loading, so
 * the demo doesn't flash before a show's own shots.
 */
export function _directorTrack(
    stored: readonly CinemaShot[] | null,
    demo: () => CinemaShot[],
): CinemaShot[] | null {
    if (stored === null) return null;
    return stored.length > 0 ? [...stored] : demo();
}

/**
 * The show's stored camera track on show time, in order. Empty when the show
 * has no shots (or they can't be read), null while they load.
 */
export function useStoredTrack(): CinemaShot[] | null {
    const shots = useQuery(cameraShotsQueryOptions());
    const presets = useQuery(cameraPresetsQueryOptions());
    const { beats, countGrid } = useTimingObjects();
    const kit = useView3dSceneStore((s) => s.kit);
    const kitId = useView3dSceneStore((s) => s.kitId);
    const listedCameras = useView3dSceneStore((s) => s.cameras);

    // A read that fails must not keep the Director from playing
    const stored: StoredCameraShot[] | null =
        shots.data ?? (shots.isError ? NO_SHOTS : null);
    const storedPresets = presets.data;

    return useMemo(() => {
        if (stored === null) return null;
        if (stored.length === 0) return [];
        return cinemaShotsFromStored(
            stored,
            _trackSources({
                beats,
                timeAtBeat: (count) => countGrid.timeAtBeat(count),
                kitId,
                kitCameras: kit?.cameras ?? [],
                listedCameras,
                presets: storedPresets ?? [],
            }),
        );
    }, [stored, storedPresets, beats, countGrid, kit, kitId, listedCameras]);
}

/**
 * Keeps the Director's track current while it is on: the show's stored
 * shots, or the demo track for a show that has none. Mounted by the camera
 * rig.
 */
export function useDirectorTrack(): void {
    const directing = useDirectorStore((s) => s.directing);
    const stored = useStoredTrack();
    const { countGrid } = useTimingObjects();

    useEffect(() => {
        if (!directing) return;
        const track = _directorTrack(stored, () =>
            countGrid.storedCount === 0
                ? []
                : demoTrack(
                      countGrid.storedCount,
                      (count) => countGrid.timeAtBeat(count) * 1000,
                  ),
        );
        if (track) useDirectorStore.getState().setTrack(track);
    }, [directing, stored, countGrid]);
}
