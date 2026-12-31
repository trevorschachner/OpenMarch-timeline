/**
 * The Ripple tool on the field (docs/timeline/ui.md UI-29): the box or shape over the performers and
 * the side of it that sweeps across them, the count each leaves on over their dot, and the bar with a ripple's numbers, or those of the performers picked
 * from it.
 */
import {
    useEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
    type ReactNode,
    type RefObject,
} from "react";
import { useShallow } from "zustand/react/shallow";
import { T, useTranslate } from "@tolgee/react";
import { useQueryClient } from "@tanstack/react-query";
import {
    AlignLeftIcon,
    AlignRightIcon,
    ArrowsInLineHorizontalIcon,
    ArrowsLeftRightIcon,
    BackspaceIcon,
    MinusIcon,
    PlusIcon,
    RepeatIcon,
    RowsIcon,
    ShuffleIcon,
    TrashIcon,
    WavesIcon,
} from "@phosphor-icons/react";
import {
    Divider,
    EditorButton,
    EDITOR_BAR,
    IconButton,
} from "@/shapes/editor/EditorBarParts";
import {
    boxAround,
    clearSpot,
    noteFieldLayersChanged,
} from "@/components/canvas/fieldLayers";
import { useBarSize, useMarchersAt } from "@/pathways/fieldBar";
import {
    EDGE_GAP_PX,
    MARCHER_REACH_PX,
    marcherBoxes,
    pathBarPlacement,
} from "@/pathways/pathBarPlacement";
import {
    fieldToElement,
    useFieldViewStore,
    type MaybeTurnedView,
} from "@/field/three/fieldView";
import { Tip } from "@/components/ui/Tip";
import type { FieldMarchers } from "@/field/three/fieldMarchers";
import { runAction } from "@/shortcuts/registry";
import type { ActionId } from "@/shortcuts/definitions";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import {
    countOn,
    countSaid,
    countsSaid,
    isSightRipple,
    turnOf,
} from "@/timeline/moveRipple";
import {
    aboutAt,
    editWindow,
    rippleSweepBegun,
    shownBox,
    useRippleStore,
    type RippleDraft,
    type RippleDrag,
    type RippleTarget,
    type ShownBox,
} from "./rippleStore";
import { KNOB_PX } from "./rippleMode";
import { placedLines, RippleLines } from "./RippleLines";
import { placedMeeting, RippleMeeting } from "./RippleMeeting";
import { RippleWaySwitch } from "./RippleWays";
import {
    canGoEachLine,
    canGoFromBothEnds,
    canGoInWaves,
    canRepeatRipple,
    canReverseRipple,
    canShuffleRipple,
    canStepPicked,
    canStepRipple,
    canGoAtOnce,
    draftOf,
    goesFromBothEnds,
    hasLines,
    LEVEL_STEPS,
    pickEveryone,
    pulledRipple,
    shownAtOnce,
    shownCounts,
    shownGroups,
    shownLines,
    wavesInGroups,
    shownParts,
    shownPicked,
    shownSuggestion,
    suggestedWindows,
    threadedRipple,
    typeRipple,
    type RippleCount,
} from "./rippleCommands";
import { selectById } from "./rippleSelect";
import { idsToSweep } from "@/pathways/marcherOrderStore";
import {
    BOX_SIDES,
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

const cornersOf = (box: Box): XY[] =>
    [
        { x: box.left, y: box.top },
        { x: box.right, y: box.top },
        { x: box.right, y: box.bottom },
        { x: box.left, y: box.bottom },
    ].map((p) => fromBox(box, p));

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

/**
 * The bar: how to draw the ripple (box, shape, point or order), what to do next, and once they ripple, how
 * many leave at a time, how far apart, and for how long; for those picked, the counts they leave and
 * arrive on. Done for touch, which has no Escape. As the shape's editor does, it sits beside what it's
 * about; with nobody yet, at the top of the field.
 */
function RippleBar({
    target,
    marchers,
    stepPx,
    isPlaying,
}: {
    target: RippleTarget | null;
    marchers: FieldMarchers;
    stepPx: number;
    isPlaying: boolean;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const { t } = useTranslate();
    // Read again as a count is stepped, or others are picked
    useRippleStore(useShallow((s) => [s.draft, s.picked, s.plan, s.sweep]));
    const place = useBesideThem(ref, target, marchers, stepPx, isPlaying);
    const counts = shownCounts();
    const picked = shownPicked();
    const suggestion = shownSuggestion();
    return (
        <div
            className={`${EDITOR_BAR} text-body text-text touch:z-30 pointer-events-auto absolute z-10 w-max max-w-[calc(100%-24px)] gap-6 whitespace-nowrap ${
                place
                    ? ""
                    : "top-[calc(var(--field-top-inset,0px)+12px)] left-1/2 -translate-x-1/2"
            }`}
            style={place ?? undefined}
            ref={ref}
            onPointerDown={(e) => e.stopPropagation()}
            data-testid="ripple-bar"
            data-field-layer={target?.ids.length ? "mover" : "task"}
        >
            <div className="flex flex-wrap items-center justify-center gap-6">
                <RippleWaySwitch className={TOUCH} />
                <Divider />
                {rippleSweepBegun() ? (
                    <Drawing />
                ) : counts ? (
                    <WholeCounts counts={counts} />
                ) : suggestion ? (
                    <Suggested />
                ) : picked ? (
                    <PickedCounts picked={picked} hint={!target?.ripple} />
                ) : (
                    <Hint target={target} />
                )}
            </div>
            <EditorButton
                onClick={() => runAction("applyShape")}
                testId="ripple-done"
                tip={{ label: t("ripple.done"), action: "applyShape" }}
            >
                {t("ripple.doneButton")}
            </EditorButton>
        </div>
    );
}

/**
 * Where the bar goes: beside the performers it's about, clear of the box, its knob, the marchers and
 * where these ones go; with nobody, at the top of the field, off the marchers there. `null`, its
 * usual place at the top, when there's no room there either, and while an order is drawn, whose way
 * it would be in. While the ripple plays it goes by where everyone stood before, so it
 * doesn't chase them.
 */
function useBesideThem(
    ref: RefObject<HTMLDivElement | null>,
    target: RippleTarget | null,
    marchers: FieldMarchers,
    stepPx: number,
    isPlaying: boolean,
): { left: number; top: number } | null {
    const view = useFieldViewStore();
    const { drawn, way } = useRippleStore(
        useShallow(({ drawn, way }) => ({ drawn, way })),
    );
    const drawing = useRippleStore(() => rippleSweepBegun());
    const now = useMarchersAt(marchers);
    const stood = useRef(now);
    const everyone = isPlaying ? stood.current : now;
    useEffect(() => {
        if (!isPlaying) stood.current = now;
    }, [isPlaying, now]);
    const size = useBarSize(ref);
    useEffect(() => {
        noteFieldLayersChanged();
        return noteFieldLayersChanged;
    }, []);
    if (size.width === 0 || drawing) return null;
    const { width, height, fw, fh, layers } = size;
    const at = (p: XY) => fieldToElement(view, p.x, p.y);
    const shape = shownBox({ target, drawn, way }, stepPx, view.zoom);
    const about = target ? aboutAt(target) : new Map<number, XY>();
    const meeting = placedMeeting(stepPx, view.zoom);
    const starts = placedLines(stepPx, view.zoom).flatMap((s) =>
        s ? [at(s.at)] : [],
    );
    if (about.size === 0) {
        const { left, top, clear } = clearSpot(
            { left: (fw - width) / 2, top: EDGE_GAP_PX, width, height },
            [...layers, ...marcherBoxes(everyone.map(at), fw, fh)],
            { left: 0, top: 0, width: fw, height: fh },
        );
        return clear ? { left, top } : null;
    }
    const arrivals = boxAround(
        [...about.keys()].flatMap((id) => target!.to.get(id) ?? []).map(at),
        MARCHER_REACH_PX,
    );
    const { left, top } = pathBarPlacement(
        {
            outline: (shape
                ? [...cornersOf(shape.box), ...(shape.outline ?? [])]
                : [...about.values()]
            ).map(at),
            knob: shape
                ? at(knobOf(shape.box, KNOB_PX / view.zoom).at)
                : undefined,
            handles: meeting
                ? [at(meeting.handles[meeting.now]!.at)]
                : starts.length > 0
                  ? starts
                  : undefined,
            width,
            height,
            fieldWidth: fw,
            fieldHeight: fh,
            // Where they go as one block: between the spots of a grid there's never room for it
            layers: [...layers, ...(arrivals ? [arrivals] : [])],
            marchers: everyone.map(at),
        },
        null,
        false,
    );
    return { left, top };
}

/** What the next drag does, with nobody to ripple yet, or why it would do nothing */
function Hint({ target }: { target: RippleTarget | null }) {
    const way = useRippleStore((s) => s.way);
    return (
        <span className="px-4" data-testid="ripple-hint">
            {target?.longer ? (
                <T keyName="ripple.longer" />
            ) : target?.at.size === 0 ? (
                <T keyName="ripple.nobodyMoves" />
            ) : target?.noneCan ? (
                <T keyName="ripple.noneCan" />
            ) : way === "box" ? (
                <T keyName="ripple.hintBox" />
            ) : way === "shape" ? (
                <T keyName="ripple.hintShape" />
            ) : way === "point" ? (
                <T keyName="ripple.hintPoint" />
            ) : (
                <T keyName="ripple.hintOrder" />
            )}
        </span>
    );
}

/** Someone is picked in an order being drawn: how to go on, and the last of them taken back */
function Drawing() {
    const { t } = useTranslate();
    const sweep = useRippleStore((s) => s.sweep);
    if (!sweep) return null;
    return (
        <>
            <span className="px-4" data-testid="ripple-hint">
                {sweep.following ? (
                    <T
                        keyName="pathways.order.bannerFollowing"
                        params={{
                            picked: sweep.picked.length,
                            count: idsToSweep(sweep).length,
                        }}
                    />
                ) : (
                    <T keyName="ripple.hintOrder" />
                )}
            </span>
            <IconButton
                label={t("pathways.order.removeLast")}
                action="shapeRemoveLastPoint"
                onClick={() => runAction("shapeRemoveLastPoint")}
                className={TOUCH}
                testId="ripple-remove-last"
            >
                <BackspaceIcon size={14} />
            </IconButton>
        </>
    );
}

/**
 * A whole ripple's numbers. Set how far apart they leave, and it takes the counts it needs; set the
 * counts in all, and how far apart follows, the one that follows in gray.
 */
function WholeCounts({
    counts,
}: {
    counts: NonNullable<ReturnType<typeof shownCounts>>;
}) {
    const { t } = useTranslate();
    const atOnce = shownAtOnce();
    const said = (which: RippleCount) => {
        const n = counts[which];
        return {
            value: n === null ? null : countsSaid(n),
            canLess: canStepRipple(which, -1),
            canMore: canStepRipple(which, 1),
            follows: counts.workedOut === which,
            onType: (typed: number) => typeRipple(which, typed),
        };
    };
    return (
        <>
            <Stepper
                {...said("together")}
                less="rippleFewerTogether"
                more="rippleMoreTogether"
                lessLabel={t("actions.ripple.fewerTogether")}
                moreLabel={t("actions.ripple.moreTogether")}
                testId="ripple-together"
            >
                <T
                    keyName={
                        shownLines() ? "ripple.atATimeEach" : "ripple.atATime"
                    }
                />
            </Stepper>
            {counts.every !== null && (
                <>
                    <Divider />
                    <Stepper
                        {...said("every")}
                        less="rippleFewerInWave"
                        more="rippleMoreInWave"
                        lessLabel={t("actions.ripple.fewerInWave")}
                        moreLabel={t("actions.ripple.moreInWave")}
                        testId="ripple-every"
                    >
                        <T
                            keyName={
                                wavesInGroups()
                                    ? "ripple.groupsInWave"
                                    : "ripple.inEachWave"
                            }
                        />
                    </Stepper>
                </>
            )}
            <Divider />
            <span className="flex items-center gap-6">
                <Stepper
                    {...said("gap")}
                    less="rippleLessApart"
                    more="rippleMoreApart"
                    lessLabel={t("actions.ripple.lessApart")}
                    moreLabel={t("actions.ripple.moreApart")}
                    testId="ripple-gap"
                >
                    <T
                        keyName="ripple.countsApart"
                        params={{ count: apart(counts.gap) }}
                    />
                </Stepper>
                {/* Leaving together, there's nobody to see go */}
                {isSightRipple(counts.gap) && atOnce !== "leave" && (
                    <Tip label={t("ripple.sightTip")}>
                        <span
                            tabIndex={0}
                            className="bg-fg-2 text-sub rounded-4 px-6 py-2"
                            data-testid="ripple-sight"
                        >
                            <T keyName="ripple.sight" />
                        </span>
                    </Tip>
                )}
            </span>
            <Divider />
            <Stepper
                {...said("counts")}
                less="rippleFewerCounts"
                more="rippleMoreCounts"
                lessLabel={t("actions.ripple.fewerCounts")}
                moreLabel={t("actions.ripple.moreCounts")}
                testId="ripple-counts"
            >
                <T
                    keyName={
                        atOnce === "arrive"
                            ? "ripple.countsLast"
                            : atOnce === "leave"
                              ? "ripple.countsFirst"
                              : "ripple.countsEach"
                    }
                    params={{ count: counts.counts ?? 2 }}
                />
            </Stepper>
            <Divider />
            <Stepper
                {...said("inAll")}
                less="rippleFewerInAll"
                more="rippleMoreInAll"
                lessLabel={t("actions.ripple.fewerInAll")}
                moreLabel={t("actions.ripple.moreInAll")}
                testId="ripple-in-all"
            >
                <T
                    keyName="ripple.countsInAll"
                    params={{ count: counts.inAll ?? 2 }}
                />
            </Stepper>
            <Divider />
            <span className="flex items-center gap-2">
                <IconButton
                    label={t("actions.ripple.leaveTogether")}
                    action="rippleLeaveTogether"
                    disabled={!canGoAtOnce()}
                    pressed={atOnce === "leave"}
                    onClick={() => runAction("rippleLeaveTogether")}
                    className={TOUCH}
                    testId="ripple-leave-together"
                >
                    <AlignLeftIcon size={14} />
                </IconButton>
                <IconButton
                    label={t("actions.ripple.arriveTogether")}
                    action="rippleArriveTogether"
                    disabled={!canGoAtOnce()}
                    pressed={atOnce === "arrive"}
                    onClick={() => runAction("rippleArriveTogether")}
                    className={TOUCH}
                    testId="ripple-arrive-together"
                >
                    <AlignRightIcon size={14} />
                </IconButton>
                {hasLines() && (
                    <IconButton
                        label={t("actions.ripple.eachLine")}
                        action="rippleEachLine"
                        disabled={!canGoEachLine()}
                        pressed={shownLines() !== null}
                        onClick={() => runAction("rippleEachLine")}
                        className={TOUCH}
                        testId="ripple-each-line"
                    >
                        <RowsIcon size={14} />
                    </IconButton>
                )}
                <IconButton
                    label={t("actions.ripple.bothEnds")}
                    action="rippleBothEnds"
                    disabled={!canGoFromBothEnds()}
                    pressed={goesFromBothEnds()}
                    onClick={() => runAction("rippleBothEnds")}
                    className={TOUCH}
                    testId="ripple-both-ends"
                >
                    <ArrowsInLineHorizontalIcon size={14} />
                </IconButton>
                <IconButton
                    label={t("actions.ripple.waves")}
                    action="rippleWaves"
                    disabled={!canGoInWaves()}
                    pressed={counts.every !== null}
                    onClick={() => runAction("rippleWaves")}
                    className={TOUCH}
                    testId="ripple-waves"
                >
                    <WavesIcon size={14} />
                </IconButton>
                <IconButton
                    label={t("actions.ripple.reverse")}
                    action="reverseRipple"
                    disabled={!canReverseRipple()}
                    onClick={() => runAction("reverseRipple")}
                    className={TOUCH}
                    testId="ripple-reverse"
                >
                    <ArrowsLeftRightIcon size={14} />
                </IconButton>
                <IconButton
                    label={t("actions.ripple.shuffle")}
                    action="shuffleRipple"
                    disabled={!canShuffleRipple()}
                    onClick={() => runAction("shuffleRipple")}
                    className={TOUCH}
                    testId="ripple-shuffle"
                >
                    <ShuffleIcon size={14} />
                </IconButton>
                <IconButton
                    label={t("actions.ripple.nextPage")}
                    action="rippleNextPage"
                    disabled={!canRepeatRipple()}
                    onClick={() => runAction("rippleNextPage")}
                    className={TOUCH}
                    testId="ripple-next-page"
                >
                    <RepeatIcon size={14} />
                </IconButton>
                <RemoveButton label={t("actions.ripple.remove")} />
            </span>
        </>
    );
}

/** Nobody selected ripples yet: how to make them, and the order they'd most likely go in */
function Suggested() {
    const { t } = useTranslate();
    return (
        <>
            <span className="px-4" data-testid="ripple-hint">
                <T keyName="ripple.hintOrderSelected" />
            </span>
            <EditorButton
                onClick={() => runAction("rippleInOrder")}
                testId="ripple-in-order"
                tip={{ label: t("ripple.inOrderTip") }}
            >
                {t("ripple.inOrder")}
            </EditorButton>
        </>
    );
}

function PickedCounts({
    picked,
    hint,
}: {
    picked: NonNullable<ReturnType<typeof shownPicked>>;
    /** They are in no ripple yet, so there's drawing one too */
    hint: boolean;
}) {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    const { way, shape } = useRippleStore(
        useShallow((s) => ({
            way: s.way,
            shape: s.drawn?.outline !== undefined,
        })),
    );
    return (
        <>
            {hint ? (
                <span className="px-4" data-testid="ripple-hint">
                    {way === "shape" && !shape ? (
                        <T keyName="ripple.hintShapeSelected" />
                    ) : way === "order" || picked.count < 2 ? (
                        <T keyName="ripple.hintOne" />
                    ) : way === "point" ? (
                        <T keyName="ripple.hintPointSelected" />
                    ) : (
                        <T keyName="ripple.hintSelected" />
                    )}
                </span>
            ) : (
                <span className="px-4" data-testid="ripple-picked">
                    <T
                        keyName="ripple.picked"
                        params={{ count: picked.count }}
                    />
                </span>
            )}
            {!hint && <Divider />}
            <Stepper
                value={picked.leave === null ? null : countSaid(picked.leave)}
                less="rippleLeaveSooner"
                more="rippleLeaveLater"
                lessLabel={t("actions.ripple.leaveSooner")}
                moreLabel={t("actions.ripple.leaveLater")}
                canLess={canStepPicked("leave", -1)}
                canMore={canStepPicked("leave", 1)}
                testId="ripple-leave"
                labelFirst
            >
                <T keyName="ripple.leaveOn" />
            </Stepper>
            <Divider />
            <Stepper
                value={picked.arrive === null ? null : countSaid(picked.arrive)}
                less="rippleArriveSooner"
                more="rippleArriveLater"
                lessLabel={t("actions.ripple.arriveSooner")}
                moreLabel={t("actions.ripple.arriveLater")}
                canLess={canStepPicked("arrive", -1)}
                canMore={canStepPicked("arrive", 1)}
                testId="ripple-arrive"
                labelFirst
            >
                <T keyName="ripple.arriveOn" />
            </Stepper>
            {!hint && (
                <>
                    <Divider />
                    <span className="flex items-center gap-2">
                        <RemoveButton label={t("ripple.removePicked")} />
                        <IconButton
                            label={t("ripple.everyoneTip")}
                            onClick={() =>
                                void pickEveryone((ids) =>
                                    selectById(queryClient, ids),
                                )
                            }
                            className={`${TOUCH} px-6`}
                            testId="ripple-everyone"
                        >
                            {t("ripple.everyone")}
                        </IconButton>
                    </span>
                </>
            )}
        </>
    );
}

const TOUCH = "touch:min-h-44 touch:min-w-44";

function RemoveButton({ label }: { label: string }) {
    return (
        <IconButton
            label={label}
            action="shapeRemoveLastPoint"
            onClick={() => runAction("removeRipple")}
            className={TOUCH}
            testId="ripple-remove"
        >
            <TrashIcon size={14} />
        </IconButton>
    );
}

/** Half a count apart is one count's part, as one count is: "½ count apart" */
const apart = (gap: number | null): number =>
    gap !== null && gap > 0 && gap <= 1 ? 1 : (gap ?? 2);

/** One count with − and + round it, and what it counts */
function Stepper({
    value,
    less,
    more,
    lessLabel,
    moreLabel,
    canLess,
    canMore,
    testId,
    labelFirst = false,
    follows = false,
    onType,
    children,
}: {
    /** As it's said; `null`: they differ */
    value: string | null;
    less: ActionId;
    more: ActionId;
    lessLabel: string;
    moreLabel: string;
    canLess: boolean;
    canMore: boolean;
    testId: string;
    labelFirst?: boolean;
    /** It follows from another number, which is the one that holds */
    follows?: boolean;
    /** Takes a number typed in its place */
    onType?: (typed: number) => void;
    children: ReactNode;
}) {
    return (
        <span className="flex items-center gap-2" data-testid={testId}>
            {labelFirst && <span className="pr-2 pl-4">{children}</span>}
            <IconButton
                label={lessLabel}
                disabled={!canLess}
                onClick={() => runAction(less)}
                className={TOUCH}
                testId={`${testId}-less`}
            >
                <MinusIcon size={14} />
            </IconButton>
            <Count
                value={value ?? "–"}
                className={follows ? "text-text-subtitle" : undefined}
                onType={canLess || canMore ? onType : undefined}
                testId={`${testId}-value`}
            />
            <IconButton
                label={moreLabel}
                disabled={!canMore}
                onClick={() => runAction(more)}
                className={TOUCH}
                testId={`${testId}-more`}
            >
                <PlusIcon size={14} />
            </IconButton>
            {!labelFirst && <span className="pl-2">{children}</span>}
        </span>
    );
}

/** The number typed, "½" and "1½" too; `null` when it's none */
export function typedCount(text: string): number | null {
    const [, whole, half] = /^(\d*(?:[.,]\d+)?)(½|\s*1\/2)?$/.exec(
        text.trim(),
    ) ?? [null, "", undefined];
    if (!whole && !half) return null;
    return Number((whole || "0").replace(",", ".")) + (half ? 0.5 : 0);
}

/** A stepper's number, which a click makes a box to type another in */
function Count({
    value,
    className = "",
    onType,
    testId,
}: {
    value: string;
    className?: string;
    onType?: (typed: number) => void;
    testId: string;
}) {
    const { t } = useTranslate();
    const [draft, setDraft] = useState<string | null>(null);
    /** Kept or dropped: its box going away blurs it too */
    const over = useRef(false);
    const size = "min-w-16 text-center tabular-nums";
    if (!onType)
        return (
            <output className={`${size} ${className}`} data-testid={testId}>
                {value}
            </output>
        );
    if (draft === null)
        return (
            <Tip label={t("ripple.typeCount")}>
                <button
                    type="button"
                    className={`${size} ${className} ${TOUCH} rounded-4 hover:text-accent min-h-24 cursor-text`}
                    onClick={() => {
                        over.current = false;
                        setDraft(value === "–" ? "" : value);
                    }}
                    data-testid={testId}
                >
                    {value}
                </button>
            </Tip>
        );
    const leave = (keep: boolean) => {
        if (over.current) return;
        over.current = true;
        const typed = keep && draft !== value ? typedCount(draft) : null;
        setDraft(null);
        if (typed !== null) onType(typed);
    };
    return (
        <input
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
            onBlur={() => leave(true)}
            onKeyDown={(e) => {
                // Its keys are its own: Enter keeps the number and doesn't also put the tool away
                e.stopPropagation();
                if (e.key === "Enter") leave(true);
                else if (e.key === "Escape") leave(false);
            }}
            inputMode="decimal"
            aria-label={t("ripple.typeCount")}
            className="rounded-4 border-stroke bg-fg-1 touch:min-h-44 w-40 border px-4 py-2 text-center tabular-nums"
            data-testid={`${testId}-input`}
        />
    );
}
