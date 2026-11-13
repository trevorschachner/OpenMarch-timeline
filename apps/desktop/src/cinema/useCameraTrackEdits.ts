import { useCallback, useMemo } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { endlessIdOf } from "@/timeline/endlessTimeline";
import {
    createCameraPresetMutationOptions,
    deleteCameraPresetMutationOptions,
    deleteCameraShotsMutationOptions,
    putCameraShotMutationOptions,
    updateCameraShotMutationOptions,
} from "@/hooks/queries/useCameraShots";
import { useCinematicsModeStore } from "@/stores/CinematicsModeStore";
import type { PresetCard } from "./presetCards";
import { shotFromCard } from "./presetCards";
import type { StoredCameraShot } from "@/view3d/core/cameraTrack";

/**
 * The Cinematics workspace's edits, by spec beat (the timeline's counts). Each is one undo step
 * through the camera track's write paths, and the shot written becomes the selected one.
 */
export function useCameraTrackEdits() {
    const queryClient = useQueryClient();
    const { beats } = useTimingObjects();
    const { mutate: put } = useMutation(
        putCameraShotMutationOptions(queryClient),
    );
    const { mutate: update } = useMutation(
        updateCameraShotMutationOptions(queryClient),
    );
    const { mutate: remove } = useMutation(
        deleteCameraShotsMutationOptions(queryClient),
    );
    const { mutate: savePreset } = useMutation(
        createCameraPresetMutationOptions(queryClient),
    );
    const { mutate: deletePreset } = useMutation(
        deleteCameraPresetMutationOptions(queryClient),
    );

    /** The id of the beat at a spec beat position: a stored beat, or one past them (endless counts) */
    const beatIdAt = useCallback(
        (beat: number) => beats[beat]?.id ?? endlessIdOf(beat),
        [beats],
    );

    return useMemo(
        () => ({
            update,
            savePreset,
            deletePreset,
            /** Moves a shot's start to another count */
            moveCut: (shotId: number, beat: number) =>
                update({ id: shotId, beatId: beatIdAt(beat) }),
            /** Puts a card's shot on a count: a new shot, or the one starting there replaced */
            insertCard: (card: PresetCard, beat: number) =>
                put(
                    { beatId: beatIdAt(beat), ...shotFromCard(card) },
                    {
                        onSuccess: (shot) =>
                            useCinematicsModeStore
                                .getState()
                                .selectShot(shot.id),
                    },
                ),
            /** Replaces how a shot's camera works with a card's */
            replaceWithCard: (shot: StoredCameraShot, card: PresetCard) =>
                update({ id: shot.id, ...shotFromCard(card, shot) }),
            removeShots: (shotIds: readonly number[]) => {
                const store = useCinematicsModeStore.getState();
                if (
                    store.selectedShotId !== null &&
                    shotIds.includes(store.selectedShotId)
                )
                    store.selectShot(null);
                remove(shotIds);
            },
        }),
        [beatIdAt, put, update, remove, savePreset, deletePreset],
    );
}
