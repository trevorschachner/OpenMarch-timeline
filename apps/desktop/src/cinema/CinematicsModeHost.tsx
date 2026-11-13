import { useEffect } from "react";
import { useTranslate } from "@tolgee/react";
import { readShortcutContext } from "@/shortcuts/context";
import { notifyActionHandlersChanged } from "@/shortcuts/registry";
import { useIsBasicMode } from "@/stores/EditorModeStore";
import {
    useCinematicsModeStore,
    useIsCinematicsMode,
} from "@/stores/CinematicsModeStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { useCinemaShow } from "@/hooks/useCinemaShow";
import { presetCards } from "./presetCards";
import type { Translate } from "./shotText";
import { useChooseCard } from "./useChooseCard";

/** The palette card a key chooses: 1 to 9, with no modifier held. */
export function cardIndexOfKey(
    event: Pick<
        KeyboardEvent,
        "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
    >,
): number | null {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
        return null;
    return /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : null;
}

/** Keys 1 to 9 choose a palette card; Esc lets go of the selected shot. */
function CinematicsKeys() {
    const { t } = useTranslate();
    const { shots, presets } = useCinemaShow();
    const chooseCard = useChooseCard(shots);
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.repeat) return;
            const context = readShortcutContext();
            // Typing in Notes or a preset's name, or an open menu, takes the key
            if (context.modalOpen || context.inTextInput) return;
            if (event.key === "Escape") {
                const store = useCinematicsModeStore.getState();
                if (store.selectedShotId === null) return;
                event.preventDefault();
                store.selectShot(null);
                return;
            }
            const index = cardIndexOfKey(event);
            if (index === null) return;
            const card = presetCards(presets, t as Translate)[index];
            if (!card) return;
            event.preventDefault();
            chooseCard(card);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [chooseCard, presets, t]);
    return null;
}

/**
 * Runs Cinematics (`CinematicsModeStore`), the workspace that edits the camera track. Going in
 * leaves anything mid-edit on the drill, as Preview does, and Basic, which has no Cinematics,
 * leaves it. Mount once, in the editor.
 */
export function CinematicsModeHost() {
    const on = useIsCinematicsMode();
    const basic = useIsBasicMode();

    useEffect(() => {
        if (basic && on) useCinematicsModeStore.getState().setOn(false);
    }, [basic, on]);

    useEffect(() => {
        // Cinematics turns the drill's actions off (`isActionOffInWorkspace`): buttons and the
        // palette read again
        notifyActionHandlersChanged();
        if (!on) return;
        const timeline = useTimelineSelectionStore.getState();
        if (timeline.lineDrag) timeline.cancelLineDrag();
        if (timeline.isolation) timeline.exitIsolation();
        if (timeline.playback?.kind === "preview")
            timeline.setPlayback({ kind: "on" });
    }, [on]);

    return on ? <CinematicsKeys /> : null;
}
