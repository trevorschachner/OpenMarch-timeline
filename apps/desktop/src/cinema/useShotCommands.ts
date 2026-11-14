import { useMemo } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import { toast } from "sonner";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useCinemaShow } from "@/hooks/useCinemaShow";
import { putCameraShotMutationOptions } from "@/hooks/queries/useCameraShots";
import { endlessIdOf } from "@/timeline/endlessTimeline";
import {
    displayedBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { useCinematicsModeStore } from "@/stores/CinematicsModeStore";
import { planAdd, planSplit, type ShotPlan } from "./addShot";
import { laneBlocks } from "./lane/laneMath";
import { presetCards } from "./presetCards";
import type { Translate } from "./shotText";

/** The count the playhead is on, as a spec beat. */
export const playheadBeat = () =>
    Math.max(
        0,
        Math.floor(displayedBeat(useTimelineSelectionStore.getState())),
    );

/**
 * The camera track's add commands (Cinematics workspace), each one undo step: a new shot at a
 * count or at the playhead, and the shot under the playhead split in two. The shot made becomes
 * the selected one; a count that already starts a shot selects that shot and says so.
 */
export function useShotCommands() {
    const { t: translate } = useTranslate();
    const t = translate as Translate;
    const queryClient = useQueryClient();
    const { beats } = useTimingObjects();
    const { shots, presets } = useCinemaShow();
    const { mutate: put } = useMutation(
        putCameraShotMutationOptions(queryClient),
    );

    return useMemo(() => {
        const indexOfBeat = new Map(beats.map((beat) => [beat.id, beat.index]));
        const shotById = new Map(shots.map((shot) => [shot.id, shot]));
        const blocks = laneBlocks(
            shots.map((shot) => ({
                id: shot.id,
                beat: indexOfBeat.get(shot.beatId),
            })),
            Infinity,
        );
        const select = (shotId: number) =>
            useCinematicsModeStore.getState().selectShot(shotId);
        const run = (plan: ShotPlan, beat: number) => {
            if (plan.kind === "exists") {
                select(plan.shotId);
                toast.info(t("cinema.toast.shotExists", { count: beat }));
            } else if (plan.kind === "nothing")
                toast.info(t("cinema.toast.nothingToSplit"));
            else
                put(
                    {
                        beatId: beats[plan.beat]?.id ?? endlessIdOf(plan.beat),
                        values: plan.values,
                        marcherIds: plan.marcherIds,
                    },
                    { onSuccess: (shot) => select(shot.id) },
                );
        };
        const addAt = (beat: number) =>
            run(planAdd(blocks, shotById, beat, presetCards(presets, t)), beat);
        return {
            /** A new shot at a count (a spec beat) */
            addAt,
            addAtPlayhead: () => addAt(playheadBeat()),
            /** Cuts the shot under the playhead in two */
            splitAtPlayhead: () => {
                const beat = playheadBeat();
                run(planSplit(blocks, shotById, beat), beat);
            },
        };
    }, [beats, shots, presets, put, t]);
}
