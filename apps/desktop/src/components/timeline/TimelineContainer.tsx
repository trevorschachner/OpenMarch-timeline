import AudioPlayer from "./audio/AudioPlayer";
import TimelineModePanel from "./TimelineModePanel";
import { useIsPreviewMode } from "@/stores/PreviewModeStore";
import { PreviewTimelinePanel } from "./TimelineNavigationPanel";
import { useIsCinematicsMode } from "@/stores/CinematicsModeStore";
import { CinemaTimelinePanel } from "@/cinema/CinemaTimelinePanel";

/**
 * The timeline with the audio player beside it: the drill timeline, in Preview only the music, the
 * pages and the playhead, or in Cinematics the read-only drill timeline over the Camera lane.
 * The player stays mounted across the switch. The timeline draws its own waveform lane, so the
 * player is headless: it runs playback and the timeline reads its clock.
 */
export default function TimelineContainer() {
    const preview = useIsPreviewMode();
    const cinematics = useIsCinematicsMode();
    return (
        <div
            className="flex min-h-0 flex-1 gap-8"
            data-testid="timeline-mode-container"
        >
            {cinematics ? (
                <CinemaTimelinePanel />
            ) : preview ? (
                <PreviewTimelinePanel />
            ) : (
                <TimelineModePanel />
            )}
            <AudioPlayer />
        </div>
    );
}
