/**
 * The Camera track of the Cinematics workspace: the show's camera shots as clips under the
 * read-only drill timeline (the timeline's `band` slot, as tempo mode's lanes use it). It works
 * like a video editor's track:
 *
 * - Clips butt against each other with no gaps. A clip runs from its shot's count to the next
 *   shot's, and the first clip plays from the start of the show (its lead-in is drawn lighter).
 * - A clip reads its camera angle, with who it shows under it. A transition that isn't a hard cut
 *   is a small marker on the cut.
 * - Clicking a clip makes it the one shot being edited, and shows it: unless the playhead is
 *   already inside it, it goes to where the shot has arrived. Clicking empty track lets go of it.
 * - The edge between two clips trims both: dragging it moves the cut, snapped to counts, as one
 *   undo step on release.
 * - Add shot (or a double-click anywhere on the track) puts a new clip on that count, and Split
 *   cuts the clip under the playhead in two. A preset card dropped on the track does the same
 *   with that card's angle.
 * - Delete or Backspace on a focused clip removes it, and the clip before it plays on.
 */
import {
    useMemo,
    useRef,
    useState,
    type DragEvent,
    type MouseEvent,
    type PointerEvent,
} from "react";
import clsx from "clsx";
import { useTranslate } from "@tolgee/react";
import {
    PlusIcon,
    ScissorsIcon,
    VideoCameraIcon,
    WarningIcon,
} from "@phosphor-icons/react";
import { DEFAULT_TRANSITION_MS } from "@openmarch/core";
import type {
    TimelineBand,
    TimelineBandGeometry,
} from "@/components/timeline/TimelineBand";
import Shortcut from "@/components/ui/Shortcut";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useCinemaShow } from "@/hooks/useCinemaShow";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { createTimelineBeatAxis } from "@/timeline/timelineViewModel";
import { seekTimeline } from "@/timeline/timelineTransport";
import {
    displayedBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { useCinematicsModeStore } from "@/stores/CinematicsModeStore";
import type { StoredCameraShot } from "@/view3d/core/cameraTrack";
import { PRESET_DRAG_TYPE, presetCards } from "../presetCards";
import {
    blockLabel,
    clipText,
    TRANSITION_KEYS,
    type Translate,
} from "../shotText";
import { useCameraTrackEdits } from "../useCameraTrackEdits";
import { useShotCommands } from "../useShotCommands";
import {
    dragCut,
    laneBlocks,
    snapBeat,
    wedgeBeats,
    withCutAt,
    type LaneBlock,
} from "./laneMath";

/** The track's height under the waveform: its header row, then the clips, in px. */
export const CAMERA_BAND_HEIGHT = 68;
const BLOCK_TOP = 24;
const BLOCK_HEIGHT = 40;
/** How wide the grab area on a cut is, in px. */
const EDGE_GRAB = 10;
const HEADER_BUTTON =
    "rounded-full border-stroke bg-fg-1 text-text-subtitle hover:text-accent hover:border-accent focus-visible:ring-accent pointer-events-auto flex h-18 items-center gap-4 border px-6 outline-hidden duration-150 ease-out focus-visible:ring-2";

function CameraLane({ geometry }: { geometry: TimelineBandGeometry }) {
    const { t: translate } = useTranslate();
    const t = translate as Translate;
    const { top, width, pixelsPerBeat, beatCount, leadingInset } = geometry;
    const { beats, countGrid } = useTimingObjects();
    const { shots, presets, names } = useCinemaShow();
    const { isPlaying, setIsPlaying } = useIsPlaying()!;
    const selectedShotId = useCinematicsModeStore((s) => s.selectedShotId);
    const edits = useCameraTrackEdits();
    const commands = useShotCommands();
    const laneRef = useRef<HTMLDivElement>(null);
    /** A cut being dragged: the block and the count it would land on (view beats) */
    const [drag, setDrag] = useState<{ index: number; beat: number } | null>(
        null,
    );
    /** The count a dragged preset card would land on (view beats) */
    const [dropBeat, setDropBeat] = useState<number | null>(null);

    const axis = useMemo(() => createTimelineBeatAxis(beats), [beats]);
    const shotById = useMemo(
        () => new Map(shots.map((shot) => [shot.id, shot])),
        [shots],
    );
    const stored = useMemo(() => {
        const indexOfBeat = new Map(beats.map((b) => [b.id, b.index]));
        return laneBlocks(
            shots.map((shot) => {
                const index = indexOfBeat.get(shot.beatId);
                return {
                    id: shot.id,
                    beat: index === undefined ? undefined : axis.toView(index),
                };
            }),
            beatCount,
        );
    }, [shots, beats, axis, beatCount]);
    const blocks = drag ? withCutAt(stored, drag.index, drag.beat) : stored;

    /** The transition's length in beats, from the shot's own counts or the transition's default */
    const transitionBeats = (shot: StoredCameraShot, block: LaneBlock) => {
        if (shot.transitionLength !== null) return shot.transitionLength;
        const start = axis.toSpec(block.start);
        const endSeconds =
            countGrid.timeAtBeat(start) +
            DEFAULT_TRANSITION_MS[shot.transition] / 1000;
        return countGrid.beatAtTime(endSeconds) - start;
    };

    const beatAtClientX = (clientX: number) => {
        const left = laneRef.current?.getBoundingClientRect().left ?? 0;
        return snapBeat(clientX - left, pixelsPerBeat, beatCount);
    };

    const select = (block: LaneBlock) => {
        useCinematicsModeStore.getState().selectShot(block.shotId);
        const shown = axis.toView(
            displayedBeat(useTimelineSelectionStore.getState()),
        );
        if (shown >= block.start && shown < block.end) return;
        // Past its transition, where the shot has arrived: at its first count the camera is
        // still where the shot before left it
        const shot = shotById.get(block.shotId);
        const arrival = shot
            ? Math.ceil(
                  wedgeBeats(
                      shot.transition,
                      transitionBeats(shot, block),
                      block,
                  ),
              )
            : 0;
        seekTimeline(
            countGrid,
            axis.toSpec(Math.min(block.start + arrival, block.end - 1)),
            undefined,
            { isPlaying, setIsPlaying },
        );
    };

    const onEdgeDown = (event: PointerEvent<HTMLDivElement>, index: number) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        useCinematicsModeStore.getState().selectShot(stored[index]!.shotId);
        setDrag({ index, beat: stored[index]!.start });
    };
    const onEdgeMove = (event: PointerEvent<HTMLDivElement>) => {
        if (!drag) return;
        const beat = dragCut(stored, drag.index, beatAtClientX(event.clientX));
        if (beat !== drag.beat) setDrag({ index: drag.index, beat });
    };
    const onEdgeUp = () => {
        if (!drag) return;
        const block = stored[drag.index]!;
        if (drag.beat !== block.start)
            edits.moveCut(block.shotId, axis.toSpec(drag.beat));
        setDrag(null);
    };

    /** A press on the track itself, not on a clip, a cut or a header button */
    const onTrack = (event: MouseEvent) =>
        !(event.target as Element).closest("button, [role=separator]");
    const onLaneClick = (event: MouseEvent<HTMLDivElement>) => {
        if (onTrack(event)) useCinematicsModeStore.getState().selectShot(null);
    };
    // A double-click adds a shot on the count under it, on a clip too
    const onLaneDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
        if (
            (event.target as Element).closest(
                "[data-lane-header], [role=separator]",
            )
        )
            return;
        commands.addAt(axis.toSpec(beatAtClientX(event.clientX)));
    };

    const carriesPreset = (event: DragEvent) =>
        event.dataTransfer.types.includes(PRESET_DRAG_TYPE);
    const onDragOver = (event: DragEvent<HTMLDivElement>) => {
        if (!carriesPreset(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setDropBeat(beatAtClientX(event.clientX));
    };
    const onDrop = (event: DragEvent<HTMLDivElement>) => {
        if (!carriesPreset(event)) return;
        event.preventDefault();
        setDropBeat(null);
        const key = event.dataTransfer.getData(PRESET_DRAG_TYPE);
        const card = presetCards(presets, t).find((c) => c.key === key);
        if (card)
            edits.insertCard(card, axis.toSpec(beatAtClientX(event.clientX)));
    };

    const first = blocks[0];
    return (
        <div
            ref={laneRef}
            data-testid="camera-lane"
            data-timeline-interactive="true"
            role="group"
            aria-label={t("cinema.lane.label")}
            className="absolute left-0"
            style={{ top, width, height: CAMERA_BAND_HEIGHT }}
            onClick={onLaneClick}
            onDoubleClick={onLaneDoubleClick}
            onDragOver={onDragOver}
            onDragLeave={() => setDropBeat(null)}
            onDrop={onDrop}
        >
            {/* The track's header stays at the pane's left edge while the track scrolls */}
            <div
                className="pointer-events-none absolute top-0 z-10 h-0"
                style={{ left: -leadingInset, width: width + leadingInset }}
            >
                <div
                    data-lane-header=""
                    className="text-micro sticky left-6 inline-flex h-20 items-center gap-6 font-sans"
                >
                    <span className="text-text-subtitle flex items-center gap-4">
                        <VideoCameraIcon size={11} />
                        {t("cinema.lane.label")}
                    </span>
                    <button
                        type="button"
                        data-testid="camera-add-shot"
                        title={t("cinema.lane.addShotTip")}
                        onClick={commands.addAtPlayhead}
                        className={HEADER_BUTTON}
                    >
                        <PlusIcon size={10} weight="bold" />
                        {t("cinema.lane.addShot")}
                        <Shortcut action="cinemaAddShot" />
                    </button>
                    <button
                        type="button"
                        data-testid="camera-split-shot"
                        title={t("cinema.lane.splitTip")}
                        onClick={commands.splitAtPlayhead}
                        className={HEADER_BUTTON}
                    >
                        <ScissorsIcon size={10} weight="bold" />
                        {t("cinema.lane.split")}
                        <Shortcut action="cinemaSplitShot" />
                    </button>
                </div>
            </div>
            {/* The empty track */}
            <div
                aria-hidden="true"
                className="border-stroke bg-fg-2/40 rounded-4 absolute inset-x-0 border"
                style={{ top: BLOCK_TOP, height: BLOCK_HEIGHT }}
            />
            {blocks.length === 0 && (
                <p
                    className="text-text-subtitle text-micro pointer-events-none absolute font-sans"
                    style={{ top: BLOCK_TOP + 13, left: 8 }}
                >
                    {t("cinema.lane.empty")}
                </p>
            )}
            {/* The show starts on the first shot: its clip reaches back to the start */}
            {first && first.start > 0 && shotById.get(first.shotId) && (
                <button
                    type="button"
                    tabIndex={-1}
                    data-testid="camera-lead-in"
                    title={t("cinema.lane.leadIn", {
                        label: blockLabel(
                            shotById.get(first.shotId)!,
                            names,
                            t,
                        ),
                    })}
                    onClick={() => select(first)}
                    className={clsx(
                        "rounded-l-4 absolute border border-r-0 border-dashed outline-hidden",
                        first.shotId === selectedShotId
                            ? "border-accent bg-accent/10"
                            : "border-stroke bg-fg-2/70",
                    )}
                    style={{
                        top: BLOCK_TOP,
                        left: 0,
                        width: first.start * pixelsPerBeat,
                        height: BLOCK_HEIGHT,
                    }}
                />
            )}
            {blocks.map((block) => {
                const shot = shotById.get(block.shotId);
                if (!shot) return null;
                const selected = block.shotId === selectedShotId;
                const label = blockLabel(shot, names, t);
                const { angle, detail } = clipText(shot, names, t);
                const tie = block.hiddenShotIds.length > 0;
                return (
                    <button
                        key={block.shotId}
                        type="button"
                        data-testid="camera-block"
                        data-shot-id={block.shotId}
                        data-selected={selected || undefined}
                        aria-pressed={selected}
                        aria-label={label}
                        title={
                            tie
                                ? t("cinema.lane.tie", {
                                      label,
                                      count: block.hiddenShotIds.length,
                                  })
                                : shot.transition !== "cut"
                                  ? t("cinema.clip.transition", {
                                        label,
                                        transition: t(
                                            TRANSITION_KEYS[shot.transition],
                                        ),
                                    })
                                  : label
                        }
                        onClick={() => select(block)}
                        onKeyDown={(event) => {
                            if (
                                event.key !== "Delete" &&
                                event.key !== "Backspace"
                            )
                                return;
                            event.preventDefault();
                            edits.removeShots([
                                block.shotId,
                                ...block.hiddenShotIds,
                            ]);
                        }}
                        className={clsx(
                            "rounded-4 absolute flex flex-col justify-center overflow-hidden border px-6 text-left font-sans outline-hidden duration-150 ease-out",
                            "focus-visible:ring-accent focus-visible:ring-2",
                            selected
                                ? "border-accent bg-accent/30 text-text z-[1]"
                                : "border-text/25 bg-fg-1 text-text hover:border-text/50",
                        )}
                        style={{
                            top: BLOCK_TOP,
                            // A hairline of track shows between clips: the cut
                            left: block.start * pixelsPerBeat + 1,
                            width: Math.max(
                                (block.end - block.start) * pixelsPerBeat - 2,
                                2,
                            ),
                            height: BLOCK_HEIGHT,
                        }}
                    >
                        <span className="text-sub flex min-w-0 items-center gap-4 leading-[14px] font-medium">
                            {tie && (
                                <WarningIcon
                                    size={11}
                                    className="text-yellow shrink-0"
                                />
                            )}
                            <span className="truncate">{angle}</span>
                        </span>
                        <span className="text-micro text-text-subtitle truncate leading-[12px]">
                            {detail}
                        </span>
                    </button>
                );
            })}
            {/* The cuts: each is the end of one clip and the start of the next, trimmed together */}
            {blocks.map((block, index) => {
                const shot = shotById.get(block.shotId);
                if (!shot) return null;
                const overlap =
                    wedgeBeats(
                        shot.transition,
                        transitionBeats(shot, block),
                        block,
                    ) > 0;
                return (
                    <div
                        key={block.shotId}
                        role="separator"
                        aria-orientation="vertical"
                        aria-label={t("cinema.lane.trim", {
                            label: blockLabel(shot, names, t),
                        })}
                        data-testid="camera-cut-handle"
                        data-dragging={drag?.index === index || undefined}
                        className={clsx(
                            "group/cut absolute z-[2] cursor-ew-resize touch-none",
                            "after:bg-accent after:absolute after:inset-y-0 after:left-1/2 after:w-3 after:-translate-x-1/2 after:rounded-full after:opacity-0 after:duration-150 hover:after:opacity-100 data-[dragging]:after:opacity-100",
                        )}
                        style={{
                            top: BLOCK_TOP,
                            height: BLOCK_HEIGHT,
                            left: block.start * pixelsPerBeat - EDGE_GRAB / 2,
                            width: EDGE_GRAB,
                        }}
                        onPointerDown={(event) => onEdgeDown(event, index)}
                        onPointerMove={onEdgeMove}
                        onPointerUp={onEdgeUp}
                        onPointerCancel={() => setDrag(null)}
                        onDoubleClick={(event) => event.stopPropagation()}
                    >
                        {/* Not a hard cut: the two clips overlap here */}
                        {overlap && (
                            <svg
                                aria-hidden="true"
                                data-testid="camera-transition-marker"
                                className="text-accent pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2"
                                width="12"
                                height="10"
                                viewBox="0 0 12 10"
                            >
                                <polygon
                                    points="0,0 6,5 0,10"
                                    fill="currentColor"
                                />
                                <polygon
                                    points="12,0 6,5 12,10"
                                    fill="currentColor"
                                    fillOpacity="0.55"
                                />
                            </svg>
                        )}
                    </div>
                );
            })}
            {drag && (
                <span
                    data-testid="camera-cut-count"
                    className="bg-accent text-text-invert text-micro rounded-4 pointer-events-none absolute z-20 -translate-x-1/2 px-4 font-sans"
                    style={{ top: 4, left: drag.beat * pixelsPerBeat }}
                >
                    {t("cinema.lane.count", {
                        count: axis.toSpec(drag.beat),
                    })}
                </span>
            )}
            {dropBeat !== null && (
                <div
                    aria-hidden="true"
                    data-testid="camera-drop-line"
                    className="bg-accent pointer-events-none absolute z-20 w-2 rounded-full"
                    style={{
                        top: BLOCK_TOP - 4,
                        height: BLOCK_HEIGHT + 8,
                        left: dropBeat * pixelsPerBeat - 1,
                    }}
                />
            )}
        </div>
    );
}

/** The Camera lane as the timeline's band. */
export const CAMERA_BAND: TimelineBand = {
    height: CAMERA_BAND_HEIGHT,
    render: (geometry) => <CameraLane geometry={geometry} />,
};
