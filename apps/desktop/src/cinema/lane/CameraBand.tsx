/**
 * The Camera lane of the Cinematics workspace: the show's camera shots as blocks under the
 * read-only drill timeline (the timeline's `band` slot, as tempo mode's lanes use it).
 *
 * - A block runs from its shot's count to the next shot's. It reads rig · subject · move, and a
 *   wedge at its start shows a transition that isn't a cut.
 * - Clicking a block makes it the one shot being edited, and shows it: unless the playhead is
 *   already inside it, it goes to where the shot has arrived (its start, or the end of its
 *   transition).
 * - Dragging a block's left edge moves the cut, snapped to counts, as one undo step on release.
 * - A preset card dropped on the lane puts its shot on the count under it.
 * - Delete or Backspace on a focused block removes its shot.
 */
import {
    useMemo,
    useRef,
    useState,
    type DragEvent,
    type PointerEvent,
} from "react";
import clsx from "clsx";
import { useTranslate } from "@tolgee/react";
import { VideoCameraIcon, WarningIcon } from "@phosphor-icons/react";
import { DEFAULT_TRANSITION_MS } from "@openmarch/core";
import type {
    TimelineBand,
    TimelineBandGeometry,
} from "@/components/timeline/TimelineBand";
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
import { blockLabel, TRANSITION_KEYS, type Translate } from "../shotText";
import { useCameraTrackEdits } from "../useCameraTrackEdits";
import {
    dragCut,
    laneBlocks,
    snapBeat,
    wedgeBeats,
    withCutAt,
    type LaneBlock,
} from "./laneMath";

/** The lane's height under the waveform, and a block's inside it, in px. */
export const CAMERA_BAND_HEIGHT = 52;
const BLOCK_TOP = 16;
const BLOCK_HEIGHT = 30;
/** How wide a block's draggable left edge is, in px. */
const EDGE_GRAB = 8;

function CameraLane({ geometry }: { geometry: TimelineBandGeometry }) {
    const { t: translate } = useTranslate();
    const t = translate as Translate;
    const { top, width, pixelsPerBeat, beatCount, leadingInset } = geometry;
    const { beats, countGrid } = useTimingObjects();
    const { shots, presets, names } = useCinemaShow();
    const { isPlaying, setIsPlaying } = useIsPlaying()!;
    const selectedShotId = useCinematicsModeStore((s) => s.selectedShotId);
    const edits = useCameraTrackEdits();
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

    return (
        <div
            ref={laneRef}
            data-testid="camera-lane"
            data-timeline-interactive="true"
            role="group"
            aria-label={t("cinema.lane.label")}
            className="absolute left-0"
            style={{ top, width, height: CAMERA_BAND_HEIGHT }}
            onDragOver={onDragOver}
            onDragLeave={() => setDropBeat(null)}
            onDrop={onDrop}
        >
            {/* The lane's name stays at the pane's left edge while the lane scrolls */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 h-0"
                style={{ left: -leadingInset, width: width + leadingInset }}
            >
                <span className="text-text-subtitle text-micro sticky left-6 inline-flex h-16 items-center gap-4 font-sans">
                    <VideoCameraIcon size={11} />
                    {t("cinema.lane.label")}
                </span>
            </div>
            <div
                aria-hidden="true"
                className="border-stroke bg-fg-2/30 rounded-4 absolute inset-x-0 border border-dashed"
                style={{ top: BLOCK_TOP, height: BLOCK_HEIGHT }}
            />
            {blocks.length === 0 && (
                <p
                    className="text-text-subtitle text-micro pointer-events-none absolute font-sans"
                    style={{ top: BLOCK_TOP + 8, left: 8 }}
                >
                    {t("cinema.lane.empty")}
                </p>
            )}
            {blocks.map((block, index) => {
                const shot = shotById.get(block.shotId);
                if (!shot) return null;
                const selected = block.shotId === selectedShotId;
                const label = blockLabel(shot, names, t);
                const blockWidth = (block.end - block.start) * pixelsPerBeat;
                const wedge =
                    wedgeBeats(
                        shot.transition,
                        transitionBeats(shot, block),
                        block,
                    ) * pixelsPerBeat;
                const tie = block.hiddenShotIds.length > 0;
                return (
                    <div
                        key={block.shotId}
                        className="absolute"
                        style={{
                            top: BLOCK_TOP,
                            left: block.start * pixelsPerBeat,
                            width: Math.max(blockWidth - 1, 2),
                            height: BLOCK_HEIGHT,
                        }}
                    >
                        <button
                            type="button"
                            data-testid="camera-block"
                            data-shot-id={block.shotId}
                            data-selected={selected || undefined}
                            aria-pressed={selected}
                            title={
                                tie
                                    ? t("cinema.lane.tie", {
                                          label,
                                          count: block.hiddenShotIds.length,
                                      })
                                    : wedge > 0
                                      ? t("cinema.lane.blockWithTransition", {
                                            label,
                                            transition: t(
                                                TRANSITION_KEYS[
                                                    shot.transition
                                                ],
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
                                "rounded-4 text-micro relative flex h-full w-full items-center overflow-hidden border text-left font-sans outline-hidden duration-150 ease-out",
                                "focus-visible:ring-accent focus-visible:ring-2",
                                selected
                                    ? "border-accent bg-accent/25 text-text"
                                    : "border-stroke bg-fg-2 text-text-subtitle hover:text-text hover:border-text/40",
                            )}
                        >
                            {wedge > 0 && (
                                <svg
                                    aria-hidden="true"
                                    data-testid="camera-block-wedge"
                                    className={clsx(
                                        "pointer-events-none absolute inset-y-0 left-0 h-full",
                                        selected
                                            ? "text-accent/50"
                                            : "text-text/15",
                                    )}
                                    width={wedge}
                                    viewBox="0 0 10 10"
                                    preserveAspectRatio="none"
                                >
                                    <polygon
                                        points="0,0 10,10 0,10"
                                        fill="currentColor"
                                    />
                                </svg>
                            )}
                            <span className="relative flex min-w-0 items-center gap-4 px-8">
                                {tie && (
                                    <WarningIcon
                                        size={11}
                                        className="text-yellow shrink-0"
                                    />
                                )}
                                <span className="truncate">{label}</span>
                            </span>
                        </button>
                        {/* The cut: this shot's start, dragged along the counts */}
                        <div
                            role="separator"
                            aria-orientation="vertical"
                            aria-label={t("cinema.lane.cut", { label })}
                            data-testid="camera-cut-handle"
                            data-dragging={drag?.index === index || undefined}
                            className={clsx(
                                "absolute inset-y-0 cursor-ew-resize touch-none",
                                "after:bg-accent after:absolute after:inset-y-2 after:left-1/2 after:w-2 after:-translate-x-1/2 after:rounded-full after:opacity-0 after:duration-150 hover:after:opacity-100 data-[dragging]:after:opacity-100",
                            )}
                            style={{ left: -EDGE_GRAB / 2, width: EDGE_GRAB }}
                            onPointerDown={(event) => onEdgeDown(event, index)}
                            onPointerMove={onEdgeMove}
                            onPointerUp={onEdgeUp}
                            onPointerCancel={() => setDrag(null)}
                        />
                    </div>
                );
            })}
            {drag && (
                <span
                    data-testid="camera-cut-count"
                    className="bg-accent text-text-invert text-micro rounded-4 pointer-events-none absolute -translate-x-1/2 px-4 font-sans"
                    style={{ top: 0, left: drag.beat * pixelsPerBeat }}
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
                    className="bg-accent pointer-events-none absolute w-2 rounded-full"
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
