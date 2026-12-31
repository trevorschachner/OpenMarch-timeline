/**
 * The Ripple tool on the field (docs/timeline/ui.md UI-29): the box or shape over the performers and
 * the side of it that sweeps across them, the count each leaves on over their dot, and the bar
 * (`RippleBar`).
 */
import { useMemo, useSyncExternalStore } from "react";
import { useShallow } from "zustand/react/shallow";
import {
    fieldToElement,
    useFieldViewStore,
    type MaybeTurnedView,
} from "@/field/three/fieldView";
import type { FieldMarchers } from "@/field/three/fieldMarchers";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { countOn, countSaid, turnOf } from "@/timeline/moveRipple";
import {
    aboutAt,
    editWindow,
    shownBox,
    useRippleStore,
    type RippleDraft,
    type RippleDrag,
    type RippleTarget,
    type ShownBox,
} from "./rippleStore";
import { KNOB_PX } from "./rippleMode";
import { RippleLines } from "./RippleLines";
import { RippleMeeting } from "./RippleMeeting";
import { RippleBar } from "./RippleBar";
import {
    draftOf,
    LEVEL_STEPS,
    pulledRipple,
    shownGroups,
    shownParts,
    suggestedWindows,
    threadedRipple,
} from "./rippleCommands";
import {
    BOX_SIDES,
    cornersOf,
    fromBox,
    groupLines,
    knobOf,
    markerAt,
    markerIn,
    markerStops,
    oppositeTo,
    levelOf,
    sweepOf,
    type Box,
    type BoxSide,
} from "./rippleBox";
import type { XY } from "./rippleLoop";

const INK = "#1c1f26";
const COUNT_FONT = 11;
const COUNT_HEIGHT = 16;

/**
 * The counts to show, by performer: the beat each leaves on, or arrives on when they all leave
 * together. During a drag, of those it hit or went through
 */
function leavingBeats(
    target: RippleTarget | null,
    drag: RippleDrag | null,
    /** Who an order being drawn has gone through; `null` with none begun */
    thread: readonly number[] | null,
    draft: RippleDraft | null,
    step: number,
): ReadonlyMap<number, number> {
    if (!target) return new Map();
    const pull = drag?.kind === "pull" ? drag : null;
    if (pull || thread) {
        const made = pull
            ? pulledRipple(pull, target, step)
            : threadedRipple(thread!, target);
        const gone = new Set(pull ? pull.hits.keys() : thread);
        return new Map(
            [...(made?.windows ?? [])]
                .filter(([id]) => gone.has(id))
                .map(([id, w]) => [id, turnOf(w, made!.plan.atOnce)]),
        );
    }
    const atOnce = (draft ? draft.plan : target.ripple)?.atOnce;
    const now = new Map(
        [...target.windows]
            .filter(([, w]) => w.rippled)
            .map(([id, w]) => [id, w.start]),
    );
    for (const { windows } of [target.ripple, draft].filter((w) => !!w))
        for (const [id, w] of windows) now.set(id, turnOf(w, atOnce));
    return now;
}

export function RippleOverlay({
    marchers,
    stepPx,
    isPlaying,
}: {
    marchers: FieldMarchers;
    stepPx: number;
    isPlaying: boolean;
}) {
    const {
        on,
        way,
        target,
        drag,
        sweep,
        meeting,
        draft: stepped,
    } = useRippleStore();
    // The order drawn so far: Set order's line shows it (`MarcherOrderOverlay`)
    const picked = sweep?.picked;
    const thread = picked && picked.length > 0 ? picked : null;
    const draft = draftOf(stepped, target);
    const version = useSyncExternalStore(
        marchers.subscribe,
        () => marchers.version,
    );
    const view = useFieldViewStore(
        useShallow((s) => ({
            width: s.width,
            height: s.height,
            zoom: s.zoom,
            panX: s.panX,
            panY: s.panY,
            turn: s.turn,
            angle: s.angle,
            field: s.field,
        })),
    );
    const boxes = useTimelineSelectionStore((s) => s.pageBoxes);
    const suggested = useMemo(() => {
        // Read again once orders are drawn, or a count is stepped
        void target;
        void way;
        void stepped;
        return drag || thread
            ? new Map<number, number>()
            : new Map([...suggestedWindows()].map(([id, w]) => [id, w.start]));
    }, [target, way, stepped, drag, thread]);
    const leaving = useMemo(
        () => leavingBeats(target, drag, thread, draft, stepPx),
        [target, drag, thread, draft, stepPx],
    );
    const beats = useMemo(
        () => new Map([...leaving, ...suggested]),
        [leaving, suggested],
    );
    const counts = useMemo(() => {
        void version;
        const placed: { id: number; x: number; y: number; text: string }[] = [];
        for (const [id, p] of marchers.drawn([...beats.keys()])) {
            const at = fieldToElement(view, p.x, p.y);
            const text = countSaid(countOn(beats.get(id)!, boxes));
            // Too close together to read: the first of them speaks for the rest
            if (
                !placed.some(
                    (o) =>
                        Math.abs(o.x - at.x) <
                            (countWidth(o.text) + countWidth(text)) / 2 &&
                        Math.abs(o.y - at.y) < COUNT_HEIGHT,
                )
            )
                placed.push({ id, x: at.x, y: at.y, text });
        }
        return placed;
    }, [marchers, version, beats, boxes, view]);

    if (!on) return null;
    return (
        <>
            <svg
                className="pointer-events-none absolute inset-0 z-[5] h-full w-full"
                data-testid="ripple-overlay"
                fontFamily="Inter, system-ui, Arial, sans-serif"
            >
                {isPlaying ? (
                    <PlayingBox
                        view={view}
                        stepPx={stepPx}
                        beat={marchers.drawnBeat}
                    />
                ) : (
                    <RestingBox view={view} stepPx={stepPx} />
                )}
                {!isPlaying &&
                    counts.map(({ id, x, y, text }) => (
                        <g
                            key={id}
                            opacity={suggested.has(id) ? 0.6 : 1}
                            data-testid={
                                suggested.has(id)
                                    ? "ripple-suggested"
                                    : "ripple-count"
                            }
                            data-marcher={id}
                        >
                            <rect
                                x={x - countWidth(text) / 2}
                                y={y - COUNT_HEIGHT / 2}
                                width={countWidth(text)}
                                height={COUNT_HEIGHT}
                                rx={COUNT_HEIGHT / 2}
                                fill="#fff"
                                stroke="rgba(28,31,38,0.35)"
                            />
                            <text
                                x={x}
                                y={y + 4}
                                textAnchor="middle"
                                fontSize={COUNT_FONT}
                                fontWeight={600}
                                fill={INK}
                            >
                                {text}
                            </text>
                        </g>
                    ))}
            </svg>
            {!drag && !isPlaying && !thread && (
                <>
                    <RippleMeeting view={view} stepPx={stepPx} />
                    <RippleLines view={view} stepPx={stepPx} />
                </>
            )}
            {!drag && !meeting && (!sweep?.pointer || sweep.following) && (
                <RippleBar
                    target={target}
                    marchers={marchers}
                    stepPx={stepPx}
                    isPlaying={isPlaying}
                />
            )}
        </>
    );
}

const countWidth = (text: string): number => 10 + text.length * 7;

/** `points` as an SVG `points` attribute, on screen */
const onScreen = (view: MaybeTurnedView, points: readonly XY[]): string =>
    points
        .map((p) => fieldToElement(view, p.x, p.y))
        .map((p) => `${p.x},${p.y}`)
        .join(" ");

/** Where the grip of `side` is: the middle of a side, or its corner */
function gripOf(box: Box, side: BoxSide): XY {
    const is = (name: string) => side.toLowerCase().includes(name);
    return fromBox(box, {
        x: is("left")
            ? box.left
            : is("right")
              ? box.right
              : (box.left + box.right) / 2,
        y: is("top")
            ? box.top
            : is("bottom")
              ? box.bottom
              : (box.top + box.bottom) / 2,
    });
}

/** The box, or the shape drawn by hand with the box its grips are on faint round it */
function BoxFrame({
    view,
    shape: { box, outline },
}: {
    view: MaybeTurnedView;
    shape: Pick<ShownBox, "box" | "outline">;
}) {
    return (
        <>
            <polygon
                points={onScreen(view, cornersOf(box))}
                className={
                    outline
                        ? "stroke-accent fill-none"
                        : "fill-accent/10 stroke-accent"
                }
                strokeWidth={outline ? 1 : 1.5}
                strokeOpacity={outline ? 0.6 : 1}
                strokeDasharray={outline ? "4 4" : undefined}
                strokeLinejoin="round"
                data-testid="ripple-box"
            />
            {outline && (
                <polygon
                    points={onScreen(view, outline)}
                    className="fill-accent/10 stroke-accent"
                    strokeWidth={1.5}
                    strokeLinejoin="round"
                    data-testid="ripple-shape"
                />
            )}
        </>
    );
}

/** The side sweeping across the box, or the edge of the shape drawn */
function Marker({
    view,
    shape,
    side,
    at,
}: {
    view: MaybeTurnedView;
    shape: ShownBox;
    side: BoxSide;
    /** How far across it is, in field units */
    at: number;
}) {
    const lines = markerIn(shape.box, sweepOf(shape, side), at);
    if (lines.length === 0) return null;
    return (
        <g data-testid="ripple-marker">
            {lines.map((line, i) => (
                <polyline
                    key={i}
                    points={onScreen(view, line)}
                    className="stroke-accent fill-none"
                    strokeWidth={5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
            ))}
        </g>
    );
}

/** The knob that turns the box, on its stem */
function Knob({
    view,
    box,
    held,
}: {
    view: MaybeTurnedView & { readonly zoom: number };
    box: Box;
    held: boolean;
}) {
    const knob = knobOf(box, KNOB_PX / view.zoom);
    const from = fieldToElement(view, knob.stem.x, knob.stem.y);
    const { x, y } = fieldToElement(view, knob.at.x, knob.at.y);
    return (
        <g data-testid="ripple-knob">
            <line
                x1={from.x}
                y1={from.y}
                x2={x}
                y2={y}
                className="stroke-accent"
                strokeWidth={1.5}
            />
            <circle
                cx={x}
                cy={y}
                r={held ? 8 : 6}
                fill="#fff"
                className="stroke-accent"
                strokeWidth={2}
            />
            <circle cx={x} cy={y} r={2} className="fill-accent" />
        </g>
    );
}

/** As the ripple plays: the side that was pulled goes across again, with the performers it sends */
function PlayingBox({
    view,
    stepPx,
    beat,
}: {
    view: MaybeTurnedView;
    stepPx: number;
    beat: number | null;
}) {
    const { target, swept, plan } = useRippleStore(
        useShallow(({ target, swept, plan }) => ({ target, swept, plan })),
    );
    const markers = useMemo(() => {
        // Read again once the ripple is another
        void plan;
        if (!target?.ripple || !swept || swept.on !== editWindow()) return null;
        const leaves = new Map(
            [...target.ripple.windows]
                .filter(([id]) => target.at.has(id))
                .map(([id, w]) => [id, turnOf(w, target.ripple!.atOnce)]),
        );
        const { shape, side } = swept;
        const across = (
            from: BoxSide,
            sent: ReadonlyMap<number, number>,
            meets?: "first" | "last",
        ) => {
            const sweep = sweepOf(shape, from);
            const level = levelOf(shape, stepPx * LEVEL_STEPS);
            const stops = markerStops(sweep, target.at, sent, level);
            return stops
                ? [{ side: from, stops, length: sweep.length, meets }]
                : [];
        };
        const parts = shownParts();
        if (!parts) {
            const again = across(side, leaves);
            // Turned around, it comes back the other way
            return again.length > 0 ? again : across(oppositeTo(side), leaves);
        }
        const of = (ids: readonly number[]) =>
            new Map(ids.map((id) => [id, leaves.get(id) ?? NaN]));
        // Two sides, in to where they meet, or out from there
        const [near, far] = parts.outward
            ? [oppositeTo(side), side]
            : [side, oppositeTo(side)];
        const meets = parts.outward ? "first" : "last";
        return [
            ...across(near, of(parts.first), meets),
            ...across(far, of(parts.last), meets),
        ];
    }, [target, swept, plan, stepPx]);
    if (!markers || markers.length === 0 || !swept || beat === null)
        return null;
    const { shape } = swept;
    return (
        <>
            {!shape.center && <BoxFrame view={view} shape={shape} />}
            {markers.map(({ side, stops, length, meets }) => (
                <Marker
                    key={side}
                    view={view}
                    shape={shape}
                    side={side}
                    at={markerAt(stops, length, beat, meets)}
                />
            ))}
        </>
    );
}

/** While nothing plays: the box with its grips and the order's line, or what is being drawn */
function RestingBox({
    view,
    stepPx,
}: {
    view: MaybeTurnedView & { readonly zoom: number };
    stepPx: number;
}) {
    const { target, drag, drawn, way, hover, draft, plan } = useRippleStore();
    const held = useTimelineSelectionStore((s) => s.fieldHold !== null);
    const shown = shownBox({ target, drawn, way }, stepPx, view.zoom);
    const groups = useMemo(() => {
        // Read again as a count is stepped, or a side pulled
        void draft;
        void plan;
        const now = target && shownGroups();
        return now ? groupLines(now, target.at) : [];
    }, [target, draft, plan]);
    if (drag?.kind === "loop")
        return (
            <polyline
                points={onScreen(view, drag.points)}
                className="stroke-accent fill-accent/15"
                strokeWidth={3}
                strokeLinecap="round"
                strokeLinejoin="round"
                data-testid="ripple-loop"
            />
        );
    if (drag?.kind === "box") return <BoxFrame view={view} shape={drag} />;
    const shape = drag?.shape ?? shown;
    const about = shape?.at ?? (target ? aboutAt(target) : null);
    return (
        <>
            {shape && !shape.center && <BoxFrame view={view} shape={shape} />}
            {/* Where they are going, from where they stand */}
            {held &&
                target &&
                about &&
                [...about.keys()].map((id) => {
                    const to = target.to.get(id);
                    if (!to) return null;
                    const { x, y } = fieldToElement(view, to.x, to.y);
                    return (
                        <circle
                            key={id}
                            cx={x}
                            cy={y}
                            r={5}
                            className="stroke-text-subtitle fill-none"
                            strokeOpacity={0.6}
                            data-testid="ripple-arrival"
                        />
                    );
                })}
            {!drag &&
                groups.map(([a, b], i) => (
                    <polyline
                        key={i}
                        points={onScreen(view, [a, b])}
                        className="stroke-accent fill-none"
                        strokeOpacity={0.25}
                        strokeWidth={Math.min(22, stepPx * view.zoom * 1.2)}
                        strokeLinecap="round"
                        data-testid="ripple-group"
                    />
                ))}
            {drag?.kind === "pull" && (
                <Marker
                    view={view}
                    shape={drag.shape}
                    side={drag.side}
                    at={drag.across}
                />
            )}
            {drag?.kind === "turn" && (
                <Knob view={view} box={drag.shape.box} held />
            )}
            {!drag && shape && (
                <Grips view={view} shape={shape} hover={hover} />
            )}
        </>
    );
}

/** What the box or shape is taken hold of by: its sides and corners, and the knob */
function Grips({
    view,
    shape,
    hover,
}: {
    view: MaybeTurnedView & { readonly zoom: number };
    shape: ShownBox;
    hover: BoxSide | "knob" | null;
}) {
    return (
        <>
            {hover && hover !== "knob" && (
                <Marker view={view} shape={shape} side={hover} at={0} />
            )}
            <Knob view={view} box={shape.box} held={hover === "knob"} />
            {BOX_SIDES.map((side) => {
                const grip = gripOf(shape.box, side);
                const { x, y } = fieldToElement(view, grip.x, grip.y);
                return (
                    <circle
                        key={side}
                        cx={x}
                        cy={y}
                        r={side === hover ? 7 : 5}
                        className="fill-accent"
                        stroke="#fff"
                        strokeWidth={1.5}
                        data-testid={`ripple-side-${side}`}
                    />
                );
            })}
        </>
    );
}
