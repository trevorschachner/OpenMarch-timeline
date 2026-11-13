import { useCallback } from "react";
import {
    displayedBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { useCinematicsModeStore } from "@/stores/CinematicsModeStore";
import type { StoredCameraShot } from "@/view3d/core/cameraTrack";
import type { PresetCard } from "./presetCards";
import { useCameraTrackEdits } from "./useCameraTrackEdits";

/**
 * Choosing a palette card, by a click or keys 1 to 9: it replaces the selected shot's camera work,
 * or with no shot selected puts a new shot at the playhead.
 */
export function useChooseCard(shots: readonly StoredCameraShot[]) {
    const edits = useCameraTrackEdits();
    return useCallback(
        (card: PresetCard) => {
            const { selectedShotId } = useCinematicsModeStore.getState();
            const selected = shots.find((shot) => shot.id === selectedShotId);
            if (selected) edits.replaceWithCard(selected, card);
            else
                edits.insertCard(
                    card,
                    Math.max(
                        0,
                        Math.floor(
                            displayedBeat(useTimelineSelectionStore.getState()),
                        ),
                    ),
                );
        },
        [edits, shots],
    );
}
