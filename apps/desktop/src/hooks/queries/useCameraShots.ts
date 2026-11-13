import {
    mutationOptions,
    queryOptions,
    type QueryClient,
} from "@tanstack/react-query";
import { db } from "@/global/database/db";
import {
    createCameraPreset,
    deleteCameraPresets,
    deleteCameraShots,
    getCameraPresets,
    getCameraShots,
    putCameraShot,
    updateCameraShots,
    type ModifiedCameraShotArgs,
    type NewCameraPresetArgs,
    type NewCameraShotArgs,
} from "@/db-functions/cameraShots";
import { conToastError } from "@/utilities/utils";
import tolgee from "@/global/singletons/Tolgee";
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

/*
 * The Cinematics workspace's edits. Each is one undo step (`transactionWithHistory`), and each
 * refreshes the track here and in the 3D View, so the Director plays the edit at once.
 */

const invalidateCameraPresets = (qc: QueryClient) =>
    qc.invalidateQueries({ queryKey: cameraPresetKeys.all() });

/** Puts a shot on a beat: a new shot, or the one already starting there with the new values. */
export const putCameraShotMutationOptions = (qc: QueryClient) =>
    mutationOptions({
        mutationFn: (shot: NewCameraShotArgs) => putCameraShot({ db, shot }),
        onSuccess: () => invalidateCameraTrack(qc),
        onError: (error, shot) => {
            conToastError(tolgee.t("cinema.errors.addShot"), error, shot);
        },
    });

/** Changes a shot: its beat (a moved cut), any of its values, or a hand-picked set's marchers. */
export const updateCameraShotMutationOptions = (qc: QueryClient) =>
    mutationOptions({
        mutationFn: (shot: ModifiedCameraShotArgs) =>
            updateCameraShots({ db, modifiedShots: [shot] }),
        onSuccess: () => invalidateCameraTrack(qc),
        onError: (error, shot) => {
            conToastError(tolgee.t("cinema.errors.updateShot"), error, shot);
        },
    });

/** Removes shots. */
export const deleteCameraShotsMutationOptions = (qc: QueryClient) =>
    mutationOptions({
        mutationFn: (shotIds: readonly number[]) =>
            deleteCameraShots({ db, shotIds: new Set(shotIds) }),
        onSuccess: () => invalidateCameraTrack(qc),
        onError: (error, shotIds) => {
            conToastError(tolgee.t("cinema.errors.deleteShot"), error, shotIds);
        },
    });

/** Saves a preset to the show. */
export const createCameraPresetMutationOptions = (qc: QueryClient) =>
    mutationOptions({
        mutationFn: (newPreset: NewCameraPresetArgs) =>
            createCameraPreset({ db, newPreset }),
        onSuccess: () => invalidateCameraPresets(qc),
        onError: (error, preset) => {
            conToastError(tolgee.t("cinema.errors.savePreset"), error, preset);
        },
    });

/** Removes a preset from the show. Shots made from it keep their own values. */
export const deleteCameraPresetMutationOptions = (qc: QueryClient) =>
    mutationOptions({
        mutationFn: (presetId: number) =>
            deleteCameraPresets({ db, presetIds: new Set([presetId]) }),
        onSuccess: async () => {
            await invalidateCameraPresets(qc);
            // A shot whose rig names the preset falls back to the press box
            await invalidateCameraTrack(qc);
        },
        onError: (error, presetId) => {
            conToastError(
                tolgee.t("cinema.errors.deletePreset"),
                error,
                presetId,
            );
        },
    });
