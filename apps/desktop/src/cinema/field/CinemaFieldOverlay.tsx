/**
 * The selected camera shot on the 2D field (Cinematics workspace): who it is about, ringed, and
 * its camera, drawn from above as the wedge of ground in its picture, so you see where the
 * camera sits. An SVG over the WebGL field in screen space, like `FieldOverlay`; it takes no
 * pointer events.
 *
 * The camera is the shot's own pose at the time the field shows (`cameraAt`'s subject framing
 * over the editor's resolver), so it moves with the subject and the shot's move as the show is
 * scrubbed or played.
 */
import { useEffect, useMemo, useState } from "react";
import { useTranslate } from "@tolgee/react";
import {
    boundsOf,
    fieldFootprint,
    stepMeters,
    worldToPixels,
    type FieldProperties,
    type WorldPoint,
} from "@openmarch/core";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useCinemaShow } from "@/hooks/useCinemaShow";
import { useQuery } from "@tanstack/react-query";
import { storedVenueSettingsQueryOptions } from "@/hooks/queries/useVenueSettings";
import { getLivePlaybackPosition } from "@/components/timeline/audio/AudioPlayer";
import {
    displayedBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { useCinematicsModeStore } from "@/stores/CinematicsModeStore";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { fieldToElement, useFieldViewStore } from "@/field/three/fieldView";
import { ShowPositions } from "@/view3d/positions";
import { useCinemaContextOf } from "@/view3d/window/cinema/subjectPoints";
import { rigName, type Translate } from "../shotText";
import { clampToBox, FRUSTUM_ASPECT, frustumOnGround } from "./frustum";
import { editorTrack, selectedShotPose } from "./selectedShotPose";

/** The shot's color on the field: the app's accent, which reads on turf and on a field image. */
const INK = "var(--color-accent)";
const CASING = "rgba(0, 0, 0, 0.45)";
/** A subject's ring round each marcher, in CSS px. */
const RING_RADIUS = 7;
/** Above this many marchers only the circle round the subject is drawn, not a ring each. */
const MAX_RINGS = 60;
/** The camera marker's radius, and how far inside the pane it stays, in CSS px. */
const MARKER_RADIUS = 11;
const MARKER_MARGIN = 18;
/** How often the camera is redrawn while the show plays, in ms. */
const PLAYING_REFRESH_MS = 100;

/** The show time the field shows, in ms: the playhead, or the live position while playing. */
function useShownMs(): number {
    const { isPlaying } = useIsPlaying()!;
    const { countGrid } = useTimingObjects();
    const beat = useTimelineSelectionStore(displayedBeat);
    const [liveMs, setLiveMs] = useState<number | null>(null);
    useEffect(() => {
        if (!isPlaying) {
            setLiveMs(null);
            return;
        }
        const read = () => setLiveMs(getLivePlaybackPosition() * 1000);
        read();
        const timer = setInterval(read, PLAYING_REFRESH_MS);
        return () => clearInterval(timer);
    }, [isPlaying]);
    return liveMs ?? countGrid.timeAtBeat(beat) * 1000;
}

export default function CinemaFieldOverlay({
    fieldProperties,
}: {
    fieldProperties: FieldProperties;
}) {
    const { t: translate } = useTranslate();
    const t = translate as Translate;
    const selectedShotId = useCinematicsModeStore((s) => s.selectedShotId);
    const { shots, presets, savedViews, names } = useCinemaShow();
    const { beats, countGrid } = useTimingObjects();
    const { data: venue } = useQuery(storedVenueSettingsQueryOptions());
    const resolver = useTimelineResolverStore((s) => s.resolver);
    // The resolver changes in place: its version says when positions did
    const version = useTimelineResolverStore((s) => s.version);
    const view = useFieldViewStore();
    const ms = useShownMs();

    const positions = useMemo(
        () => (resolver ? new ShowPositions(resolver, countGrid) : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [resolver, version, countGrid],
    );
    const ctx = useCinemaContextOf(positions, FRUSTUM_ASPECT);
    const track = useMemo(
        () =>
            editorTrack({
                shots,
                beats,
                timeAtBeat: (count) => countGrid.timeAtBeat(count),
                venue: venue?.kit ?? null,
                savedViews,
                presets,
            }),
        [shots, beats, countGrid, venue, savedViews, presets],
    );

    const stored = shots.find((shot) => shot.id === selectedShotId);
    const shot = track.find((s) => s.id === String(selectedShotId));
    if (!stored || !shot || !ctx || selectedShotId === null) return null;
    const pose = selectedShotPose(track, selectedShotId, ms, ctx);
    if (!pose) return null;

    const toElement = (point: WorldPoint) => {
        const pixels = worldToPixels(fieldProperties, point);
        return fieldToElement(view, pixels.x, pixels.y);
    };
    /** CSS px per meter on the ground */
    const scale =
        (view.zoom * fieldProperties.pixelsPerStep) /
        stepMeters(fieldProperties);

    // Who the shot is about now: the band's center is about the whole band
    const subject =
        shot.subject.kind === "center"
            ? { kind: "band" as const }
            : shot.subject;
    const points = ctx.subjectPoints(subject, ms);
    const bounds =
        points.length > 0
            ? boundsOf(points, fieldFootprint(fieldProperties))
            : null;
    const center = bounds && toElement({ x: bounds.cx, z: bounds.cz });

    const frustum = frustumOnGround(pose);
    const outline = (
        frustum.kind === "wedge"
            ? [frustum.eye, frustum.left, frustum.right]
            : frustum.corners
    )
        .map(toElement)
        .map(({ x, y }) => `${x},${y}`)
        .join(" ");
    const eye = toElement(frustum.eye);
    const target = toElement(frustum.target);
    const marker = clampToBox(eye, view, MARKER_MARGIN);
    const label = rigName(stored.rig, stored.rigSettings, names, t);
    // About 6 px a letter at this size: close enough for a pill
    const labelWidth = label.length * 6 + 14;
    const labelLeft = marker.x > view.width / 2;

    return (
        <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            data-testid="cinema-field-overlay"
            role="img"
            aria-label={t("cinema.field.label", { rig: label })}
        >
            {bounds && center && (
                <circle
                    data-testid="cinema-subject-bounds"
                    cx={center.x}
                    cy={center.y}
                    r={bounds.radius * scale}
                    fill="none"
                    stroke={INK}
                    strokeWidth={1.5}
                    strokeDasharray="6 4"
                />
            )}
            {points.length <= MAX_RINGS &&
                points.map((point, index) => {
                    const at = toElement(point);
                    return (
                        <circle
                            key={index}
                            data-testid="cinema-subject-ring"
                            cx={at.x}
                            cy={at.y}
                            r={RING_RADIUS}
                            fill="none"
                            stroke={INK}
                            strokeWidth={2}
                        />
                    );
                })}
            <polygon
                data-testid="cinema-frustum"
                data-kind={frustum.kind}
                points={outline}
                fill={INK}
                fillOpacity={0.1}
                stroke={CASING}
                strokeWidth={3.5}
                strokeLinejoin="round"
            />
            <polygon
                points={outline}
                fill="none"
                stroke={INK}
                strokeWidth={1.5}
                strokeLinejoin="round"
            />
            {frustum.kind === "wedge" && (
                <line
                    x1={eye.x}
                    y1={eye.y}
                    x2={target.x}
                    y2={target.y}
                    stroke={INK}
                    strokeWidth={1}
                    strokeDasharray="2 4"
                />
            )}
            {/* The camera: where it stands, or the pane's edge nearest it when it is off the pane */}
            <g
                data-testid="cinema-camera-marker"
                data-offscreen={marker.moved || undefined}
                transform={`translate(${marker.x} ${marker.y})`}
            >
                <circle
                    r={MARKER_RADIUS}
                    fill={INK}
                    stroke="white"
                    strokeWidth={1.5}
                />
                {/* A camera, from the side: body and lens */}
                <rect
                    x={-6}
                    y={-4}
                    width={8}
                    height={8}
                    rx={1.5}
                    fill="white"
                />
                <polygon points="2,-1 6,-4 6,4 2,1" fill="white" />
                {/* Its name on a pill, toward the middle of the pane */}
                <g
                    transform={`translate(${
                        labelLeft
                            ? -MARKER_RADIUS - 6 - labelWidth
                            : MARKER_RADIUS + 6
                    } -9)`}
                >
                    <rect
                        width={labelWidth}
                        height={18}
                        rx={4}
                        fill={INK}
                        stroke="white"
                        strokeWidth={1}
                    />
                    <text
                        x={labelWidth / 2}
                        y={13}
                        textAnchor="middle"
                        fontSize={11}
                        fontFamily="inherit"
                        fill="white"
                    >
                        {label}
                    </text>
                </g>
            </g>
        </svg>
    );
}
