/**
 * The Ripple tool on the field (docs/timeline/ui.md UI-29): the box or shape over the performers and
 * the side of it that sweeps across them, the count each leaves on over their dot, and the bar with a ripple's numbers, or those of the performers picked
 * from it.
 */
import {
    useEffect,
    useMemo,
    useRef,
    useSyncExternalStore,
    type ReactNode,
    type RefObject,
} from "react";
import { useShallow } from "zustand/react/shallow";
import { T, useTranslate } from "@tolgee/react";
import { useQueryClient } from "@tanstack/react-query";
import {
    ArrowsLeftRightIcon,
    BackspaceIcon,
    MinusIcon,
    PlusIcon,
    ShuffleIcon,
    TrashIcon,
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
import type { FieldMarchers } from "@/field/three/fieldMarchers";
import { runAction } from "@/shortcuts/registry";
import type { ActionId } from "@/shortcuts/definitions";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { countOn } from "@/timeline/moveRipple";
import {
    aboutAt,
    editWindow,
    rippleSweepBegun,
    shownBox,
    useRippleStore,
    type RippleDraft,
    type RippleDrag,
    type RippleTarget,
    type RippleThread,
    type ShownBox,
} from "./rippleStore";
import { KNOB_PX } from "./rippleMode";
import { RippleWaySwitch } from "./RippleWays";
import {
    canReverseRipple,
    canShuffleRipple,
    canStepPicked,
    canStepRipple,
    draftOf,
    LEVEL_STEPS,
    pickEveryone,
    pulledRipple,
    shownCounts,
    shownGroups,
    shownPicked,
    shownSuggestion,
    suggestedWindows,
    threadedRipple,
} from "./rippleCommands";
import { selectById } from "./rippleSelect";
import { threadOf } from "./rippleSweep";
import { rippleCountMs } from "./useRipple";
import { idsToSweep } from "@/pathways/marcherOrderStore";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import {
    BOX_SIDES,
    fromBox,
    groupLines,
    knobOf,
    markerAt,
    markerIn,
    markerStops,
    sweepFrom,
    type Box,
    type BoxSide,
} from "./rippleBox";
import type { XY } from "./rippleLoop";

const INK = "#1c1f26";
const COUNT_FONT = 11;
const COUNT_HEIGHT = 16;

/**
 * The counts to show, by performer: the beat each leaves on. During a drag, of those it hit or went
 * through
 */
function leavingBeats(
    target: RippleTarget | null,
    drag: RippleDrag | null,
    thread: RippleThread | null,
    draft: RippleDraft | null,
    step: number,
): ReadonlyMap<number, number> {
    if (!target) return new Map();
    const drawing = drag?.kind === "pull" ? drag : thread;
    if (drawing) {
        const made =
            drag?.kind === "pull"
                ? pulledRipple(drag, target, step)
                : threadedRipple(drawing, target);
        return new Map(
            [...(made?.windows ?? [])]
                .filter(([id]) => drawing.hits.has(id))
                .map(([id, w]) => [id, w.start]),
        );
    }
    const now = new Map(
        [...target.windows]
            .filter(([, w]) => w.rippled)
            .map(([id, w]) => [id, w.start]),
    );
    for (const [id, w] of target.ripple?.windows ?? []) now.set(id, w.start);
    for (const [id, w] of draft?.windows ?? []) now.set(id, w.start);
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
        hand,
        draft: stepped,
    } = useRippleStore();
    const grid = useTimingObjects()?.countGrid;
    // The order drawn so far: Set order's line shows it (`MarcherOrderOverlay`)
    const thread = useMemo(
        () => threadOf(sweep, { hand, countMs: rippleCountMs(grid) }),
        [sweep, hand, grid],
    );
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
            const text = String(countOn(beats.get(id)!, boxes));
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
            {!drag && (!sweep?.pointer || sweep.following) && (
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
    shape: { box, outline },
    side,
    at,
}: {
    view: MaybeTurnedView;
    shape: Pick<ShownBox, "box" | "outline">;
    side: BoxSide;
    /** How far across it is, in field units */
    at: number;
}) {
    const lines = markerIn(box, sweepFrom(box, side, outline), at);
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
    const { target, swept } = useRippleStore(
        useShallow(({ target, swept }) => ({ target, swept })),
    );
    const stops = useMemo(() => {
        if (!target?.ripple || !swept || swept.on !== editWindow()) return null;
        const leaves = new Map(
            [...target.ripple.windows]
                .filter(([id]) => target.at.has(id))
                .map(([id, w]) => [id, w.start]),
        );
        return markerStops(
            sweepFrom(swept.shape.box, swept.side, swept.shape.outline),
            target.at,
            leaves,
            stepPx * LEVEL_STEPS,
        );
    }, [target, swept, stepPx]);
    if (!stops || !swept || beat === null) return null;
    const { shape, side } = swept;
    const { length } = sweepFrom(shape.box, side, shape.outline);
    return (
        <>
            <BoxFrame view={view} shape={shape} />
            <Marker
                view={view}
                shape={shape}
                side={side}
                at={markerAt(stops, length, beat)}
            />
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
            {shape && <BoxFrame view={view} shape={shape} />}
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
 * The bar: how to draw the ripple (box, shape or order), what to do next, and once they ripple, how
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
    useRippleStore(
        useShallow((s) => [s.draft, s.picked, s.plan, s.hand, s.sweep]),
    );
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
            {target?.at.size === 0 ? (
                <T keyName="ripple.nobodyMoves" />
            ) : target?.noneCan ? (
                <T keyName="ripple.noneCan" />
            ) : way === "box" ? (
                <T keyName="ripple.hintBox" />
            ) : way === "shape" ? (
                <T keyName="ripple.hintShape" />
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

function WholeCounts({
    counts,
}: {
    counts: NonNullable<ReturnType<typeof shownCounts>>;
}) {
    const { t } = useTranslate();
    return (
        <>
            <Stepper
                value={counts.together}
                less="rippleFewerTogether"
                more="rippleMoreTogether"
                lessLabel={t("actions.ripple.fewerTogether")}
                moreLabel={t("actions.ripple.moreTogether")}
                canLess={canStepRipple("together", -1)}
                canMore={canStepRipple("together", 1)}
                testId="ripple-together"
            >
                <T keyName="ripple.atATime" />
            </Stepper>
            <Divider />
            <Stepper
                value={counts.gap}
                less="rippleLessApart"
                more="rippleMoreApart"
                lessLabel={t("actions.ripple.lessApart")}
                moreLabel={t("actions.ripple.moreApart")}
                canLess={canStepRipple("gap", -1)}
                canMore={canStepRipple("gap", 1)}
                testId="ripple-gap"
            >
                <T
                    keyName="ripple.countsApart"
                    params={{ count: counts.gap ?? 2 }}
                />
            </Stepper>
            <Divider />
            <Stepper
                value={counts.counts}
                less="rippleFewerCounts"
                more="rippleMoreCounts"
                lessLabel={t("actions.ripple.fewerCounts")}
                moreLabel={t("actions.ripple.moreCounts")}
                canLess={canStepRipple("counts", -1)}
                canMore={canStepRipple("counts", 1)}
                testId="ripple-counts"
            >
                <T
                    keyName="ripple.countsEach"
                    params={{ count: counts.counts ?? 2 }}
                />
            </Stepper>
            <Divider />
            <Timing />
            <Divider />
            <span className="flex items-center gap-2">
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

/** Whether a side pulled or an order drawn sends them off evenly, or by the pace of the hand */
function Timing() {
    const { t } = useTranslate();
    const hand = useRippleStore((s) => s.hand);
    return (
        <span className="flex items-center gap-2">
            <IconButton
                label={t("ripple.steadyTip")}
                pressed={!hand}
                onClick={() => runAction("rippleSteady")}
                className={`${TOUCH} px-6`}
                testId="ripple-steady"
            >
                {t("ripple.steady")}
            </IconButton>
            <IconButton
                label={t("ripple.myHandTip")}
                pressed={hand}
                onClick={() => runAction("rippleMyHand")}
                className={`${TOUCH} px-6`}
                testId="ripple-my-hand"
            >
                {t("ripple.myHand")}
            </IconButton>
        </span>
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
                value={picked.leave}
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
                value={picked.arrive}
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
    children,
}: {
    /** `null`: they differ */
    value: number | null;
    less: ActionId;
    more: ActionId;
    lessLabel: string;
    moreLabel: string;
    canLess: boolean;
    canMore: boolean;
    testId: string;
    labelFirst?: boolean;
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
            <output className="min-w-16 text-center tabular-nums">
                {value ?? "–"}
            </output>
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
