import { isPreviewMode } from "@/stores/PreviewModeStore";
import { isCinematicsMode } from "@/stores/CinematicsModeStore";
import type { ActionId } from "./definitions";
import { isTempoModeOn, TEMPO_MODE_ACTIONS } from "@/tempo/tempoShortcuts";

/**
 * What still works in Preview, which edits nothing: files, exports, page and beat navigation,
 * playback (but the loop: Preview always plays on), go-to, and the app's own windows and lists.
 * Everything else, the selection and undo included, is off.
 */
const PREVIEW_ACTIONS: ReadonlySet<ActionId> = new Set<ActionId>([
    "launchLoadFileDialogue",
    "launchSaveFileDialogue",
    "launchNewFileDialogue",
    "closeFile",
    "openExportDialog",
    "exportCoordinateSheets",
    "exportDrillCharts",
    "exportVideo",
    "exportToMobile",
    "nextPage",
    "lastPage",
    "previousPage",
    "firstPage",
    "nextBeat",
    "previousBeat",
    "playPause",
    "playPage",
    "playOn",
    "holdFasterPlayback",
    "holdSlowerPlayback",
    "nextPlaybackSpeed",
    "previousPlaybackSpeed",
    "resetPlaybackSpeed",
    "toggleMetronome",
    "timelineGoTo",
    "openSettings",
    "checkForUpdates",
    "openView3d",
    "showShortcuts",
    "openCommandPalette",
    "togglePreview",
]);

/**
 * What works in Cinematics, which edits the camera track and watches the drill: everything
 * Preview keeps (but its own toggle goes back to it), plus undo and redo, which cover the camera
 * track, selecting marchers, for a shot's subject, and its own two: add a shot and split one.
 */
const CINEMATICS_ACTIONS: ReadonlySet<ActionId> = new Set<ActionId>([
    ...PREVIEW_ACTIONS,
    "performUndo",
    "performRedo",
    "selectAllMarchers",
    "cinemaAddShot",
    "cinemaSplitShot",
]);

/**
 * Whether the workspace on screen turns `id` off, from a key, the palette or a button: Preview
 * edits nothing, so only `PREVIEW_ACTIONS` work there, and Cinematics only `CINEMATICS_ACTIONS`.
 */
export function isActionOffInWorkspace(id: ActionId): boolean {
    if (isPreviewMode()) return !PREVIEW_ACTIONS.has(id);
    if (isCinematicsMode()) return !CINEMATICS_ACTIONS.has(id);
    // Tempo mode leaves only navigation on (`TEMPO_MODE_ACTIONS`)
    return isTempoModeOn() && !TEMPO_MODE_ACTIONS.has(id);
}
