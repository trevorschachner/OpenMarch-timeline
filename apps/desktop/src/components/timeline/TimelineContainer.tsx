import AudioPlayer from "./audio/AudioPlayer";
import TimelineModePanel from "./TimelineModePanel";
import { useIsPreviewMode } from "@/stores/PreviewModeStore";
import { PreviewTimelinePanel } from "./TimelineNavigationPanel";
// PROTOTYPE, throw away: the cue sheet (dev builds and the browser test harness)
import CueSheetPrototype, {
    CUE_SHEET_PROTOTYPE_ENABLED,
    CueSheetWindow,
    useCueSheetPrototypeStore,
} from "@/cues/prototype/CueSheet.prototype";

/**
 * The timeline with the audio player beside it: the drill timeline, or in Preview only the music, the pages and the playhead.
 * The player stays mounted across the switch. The timeline draws its own waveform lane, so the
 * player is headless: it runs playback and the timeline reads its clock.
 */
export default function TimelineContainer() {
    const preview = useIsPreviewMode();
    const open =
        useCueSheetPrototypeStore((s) => s.open) && CUE_SHEET_PROTOTYPE_ENABLED;
    const popped = useCueSheetPrototypeStore((s) => s.popped);
    const sheet = open && !popped;
    return (
        <div
            className="flex min-h-0 flex-1 gap-8"
            data-testid="timeline-mode-container"
        >
            {preview ? (
                <PreviewTimelinePanel />
            ) : sheet ? (
                <CueSheetPrototype />
            ) : (
                <TimelineModePanel />
            )}
            <AudioPlayer />
            {open && popped && <CueSheetWindow />}
        </div>
    );
}
