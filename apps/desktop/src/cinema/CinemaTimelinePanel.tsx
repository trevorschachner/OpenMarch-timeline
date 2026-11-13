import { useTimingObjects } from "@/hooks";
import { usePlaybackStopBeat } from "@/timeline/usePlaybackStopBeat";
import {
    TimelineWaveformProvider,
    type TimelineInput,
} from "@/components/timeline/Timeline";
import {
    TimelineSoundButton,
    TimelineSpeedButton,
} from "@/components/timeline/TimelineControls";
import { PlayingTimeline } from "@/components/timeline/TimelineModePanel";
import {
    NO_WAVEFORM,
    useGoToPage,
    useSavedZoomFit,
    useWaveformLane,
} from "@/components/timeline/TimelineNavigationPanel";
import { CAMERA_BAND } from "./lane/CameraBand";

const NO_CLIPS: TimelineInput[] = [];
const SOUND_BUTTON = <TimelineSoundButton />;
const SPEED_BUTTON = <TimelineSpeedButton />;

/**
 * Cinematics' timeline: the drill timeline read-only (ruler, page boxes, measures, waveform,
 * playhead, transport and zoom; no clips, window or loop), with the Camera lane under it. The
 * same `Timeline` the Editor and Preview draw, so a workspace with lanes of its own (Visuals, the
 * Light Designer) can pass its band the same way.
 */
export function CinemaTimelinePanel() {
    const { beats, pages, measures, countGrid } = useTimingObjects()!;
    const waveform = useWaveformLane(beats, countGrid);
    const goTo = useGoToPage(countGrid);
    const stopBeat = usePlaybackStopBeat();
    const zoomFit = useSavedZoomFit();
    return (
        <TimelineWaveformProvider waveform={waveform ?? NO_WAVEFORM}>
            <PlayingTimeline
                mode="collapsed"
                // No loop bar: Cinematics plays on, like Preview
                basic
                readOnly
                hideStartFlag
                showTransport
                zoomButtons
                {...zoomFit}
                className="w-full"
                beats={beats}
                pages={pages}
                measures={measures}
                timelines={NO_CLIPS}
                band={CAMERA_BAND}
                transportAccessories={SPEED_BUTTON}
                transportSecondary={SOUND_BUTTON}
                onSelectionChange={goTo}
                countGrid={countGrid}
                fitBeat={stopBeat}
            />
        </TimelineWaveformProvider>
    );
}
