import { create } from "zustand";
import { usePreviewModeStore } from "./PreviewModeStore";

/** The safe-frame overlay the 3D View draws: a picture shape, or none. */
export type SafeFrame = "off" | "16:9" | "2.39:1";

/** The next safe frame, in the order the toggle steps through. */
export const nextSafeFrame = (frame: SafeFrame): SafeFrame =>
    frame === "off" ? "16:9" : frame === "16:9" ? "2.39:1" : "off";

/**
 * Cinematics: the workspace that edits the show's camera track (ADR 0015). The drill is watched,
 * not edited: the timeline is read-only with a Camera lane under it, the inspector edits the
 * selected shot, and the field shows who the shot is about and where its camera is. Like Preview
 * it is not saved: every session opens in the Editor.
 */
interface CinematicsModeState {
    readonly on: boolean;
    /** The one shot being edited (`camera_shots.id`), or null */
    readonly selectedShotId: number | null;
    /** The safe frame shown in the 3D View while the workspace is open */
    readonly safeFrame: SafeFrame;
    readonly setOn: (on: boolean) => void;
    readonly selectShot: (shotId: number | null) => void;
    readonly setSafeFrame: (frame: SafeFrame) => void;
}

export const useCinematicsModeStore = create<CinematicsModeState>((set) => ({
    on: false,
    selectedShotId: null,
    safeFrame: "off",
    setOn: (on) => set({ on }),
    selectShot: (selectedShotId) => set({ selectedShotId }),
    setSafeFrame: (safeFrame) => set({ safeFrame }),
}));

/** Whether Cinematics is on: a hook */
export const useIsCinematicsMode = (): boolean =>
    useCinematicsModeStore((state) => state.on);

/** Whether Cinematics is on, for code outside React */
export const isCinematicsMode = (): boolean =>
    useCinematicsModeStore.getState().on;

/**
 * Whether the workspace watches the show rather than editing the drill (Preview and Cinematics):
 * Play plays on from the playhead and Stop pauses where it is, like a video, and there is no
 * loop or edit window on screen.
 */
export const watchesShow = (): boolean =>
    usePreviewModeStore.getState().isPreview || isCinematicsMode();

export type WorkspaceView = "editor" | "preview" | "cinematics";

/** The workspace on screen. Preview and Cinematics are never on together. */
export const workspaceViewOf = (
    preview: boolean,
    cinematics: boolean,
): WorkspaceView =>
    cinematics ? "cinematics" : preview ? "preview" : "editor";

/** Goes to a workspace, turning the others off. */
export function setWorkspaceView(view: WorkspaceView): void {
    usePreviewModeStore.getState().setPreview(view === "preview");
    useCinematicsModeStore.getState().setOn(view === "cinematics");
}

// Preview turned on by its own shortcut (Alt+P) leaves Cinematics
usePreviewModeStore.subscribe((state) => {
    if (state.isPreview && isCinematicsMode())
        useCinematicsModeStore.getState().setOn(false);
});
