import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { db } from "@/global/database/db";
import { getCameraPresets, getCameraShots } from "@/db-functions/cameraShots";
import type {
    StoredCameraPreset,
    StoredCameraShot,
} from "@/view3d/core/cameraTrack";
import { DEFAULT_STALE_TIME } from "./constants";

/*
 * The Director's camera track (ADR 0015). The keys are the table names, so undo and redo
 * invalidate them (`tableNamesToQueryKeys`, which also sends `camera_shot_marchers` here), and
 * the editor relays every invalidation to the 3D View, which reads the same queries through its
 * read-only database proxy.
 */

export const cameraShotKeys = {
    all: () => ["camera_shots"] as const,
};

export const cameraPresetKeys = {
    all: () => ["camera_presets"] as const,
};

/** The show's camera shots, each set with its marchers. Reading never writes. */
export const cameraShotsQueryOptions = () =>
    queryOptions<StoredCameraShot[]>({
        queryKey: cameraShotKeys.all(),
        queryFn: () => getCameraShots({ db }),
        staleTime: DEFAULT_STALE_TIME,
    });

/** The show's own camera presets. Reading never writes. */
export const cameraPresetsQueryOptions = () =>
    queryOptions<StoredCameraPreset[]>({
        queryKey: cameraPresetKeys.all(),
        queryFn: () => getCameraPresets({ db }),
        staleTime: DEFAULT_STALE_TIME,
    });

/**
 * Refreshes the camera track, here and in the 3D View: after a write to it, and after counts
 * are deleted or replaced, which moves or removes the shots on them.
 */
export const invalidateCameraTrack = (qc: QueryClient) =>
    qc.invalidateQueries({ queryKey: cameraShotKeys.all() });
