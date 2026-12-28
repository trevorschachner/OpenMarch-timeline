/**
 * The Ripple tool on the field (docs/timeline/ui.md UI-29): the box over the performers and the side
 * of it that sweeps across them, the count each performer leaves on over their dot, and the bar with
 * a ripple's numbers, or those of the performers picked from it.
 */
import { useMemo, useSyncExternalStore, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { T, useTranslate } from "@tolgee/react";
import { useQueryClient } from "@tanstack/react-query";
import {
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
import { useFieldLayerRef } from "@/components/canvas/fieldLayers";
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
    editWindow,
    shownBox,
    useRippleStore,
    type RippleDraft,
    type RippleDrag,
    type RippleTarget,
} from "./rippleStore";
import {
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
} from "./rippleCommands";
import { selectById } from "./rippleSelect";
import {
    BOX_SIDES,
    groupLines,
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

/** The counts to show, by performer: the beat each leaves on. As a side is pulled, of those it hit */
function leavingBeats(
    target: RippleTarget | null,
    drag: RippleDrag | null,
    draft: RippleDraft | null,
    step: number,
): ReadonlyMap<number, number> {
    if (!target) return new Map();
    if (drag?.kind === "pull") {
        const { windows } = pulledRipple(drag, target, step);
        return new Map(
            [...windows]
                .filter(([id]) => drag.hits.has(id))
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
    const { on, target, drag, draft: stepped } = useRippleStore();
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
    const beats = useMemo(
        () => leavingBeats(target, drag, draft, stepPx),
        [target, drag, draft, stepPx],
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
                            data-testid="ripple-count"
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
            {!drag && <RippleBar target={target} />}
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

const cornersOf = ({ left, top, right, bottom }: Box): XY[] => [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
];

/** Where the grip of `side` is: the middle of a side, or its corner */
function gripOf(box: Box, side: BoxSide): XY {
    const is = (name: string) => side.toLowerCase().includes(name);
    return {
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
    };
}

function BoxFrame({ view, box }: { view: MaybeTurnedView; box: Box }) {
    return (
        <polygon
            points={onScreen(view, cornersOf(box))}
            className="fill-accent/10 stroke-accent"
            strokeWidth={1.5}
            strokeLinejoin="round"
            data-testid="ripple-box"
        />
    );
}

/** The side sweeping across the box */
function Marker({
    view,
    box,
    side,
    at,
}: {
    view: MaybeTurnedView;
    box: Box;
    side: BoxSide;
    /** How far across it is, in field units */
    at: number;
}) {
    const line = markerIn(box, sweepFrom(box, side), at);
    return (
        line && (
            <polyline
                points={onScreen(view, line)}
                className="stroke-accent fill-none"
                strokeWidth={5}
                strokeLinecap="round"
                data-testid="ripple-marker"
            />
        )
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
            sweepFrom(swept.box, swept.side),
            target.at,
            leaves,
            stepPx * LEVEL_STEPS,
        );
    }, [target, swept, stepPx]);
    if (!stops || !swept || beat === null) return null;
    const { box, side } = swept;
    return (
        <>
            <BoxFrame view={view} box={box} />
            <Marker
                view={view}
                box={box}
                side={side}
                at={markerAt(stops, sweepFrom(box, side).length, beat)}
            />
        </>
    );
}

/** While nothing plays: the box with its grips, or what is being drawn */
function RestingBox({
    view,
    stepPx,
}: {
    view: MaybeTurnedView & { readonly zoom: number };
    stepPx: number;
}) {
    const { target, drag, drawn, picked, hover, draft, plan } =
        useRippleStore();
    const held = useTimelineSelectionStore((s) => s.fieldHold !== null);
    const shown = shownBox({ target, drawn, picked }, stepPx, view.zoom);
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
    if (drag?.kind === "box") return <BoxFrame view={view} box={drag.box} />;
    if (!shown) return null;
    const box = drag?.box ?? shown.box;
    return (
        <>
            <BoxFrame view={view} box={box} />
            {/* Where they are going, from where they stand */}
            {held &&
                target &&
                [...shown.at.keys()].map((id) => {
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
            {drag ? (
                <Marker
                    view={view}
                    box={box}
                    side={drag.side}
                    at={drag.across}
                />
            ) : (
                <>
                    {groups.map(([a, b], i) => (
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
                    {hover && (
                        <Marker view={view} box={box} side={hover} at={0} />
                    )}
                    {BOX_SIDES.map((side) => {
                        const grip = gripOf(box, side);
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
            )}
        </>
    );
}

/**
 * What to do; once they ripple, how many leave at a time, how far apart, and for how long; and for
 * those picked, the counts they leave and arrive on. Done for touch, which has no Escape.
 */
function RippleBar({ target }: { target: RippleTarget | null }) {
    const layerRef = useFieldLayerRef<HTMLDivElement>();
    const { t } = useTranslate();
    // Read again as a count is stepped, or others are picked
    useRippleStore(useShallow((s) => [s.draft, s.picked, s.plan, s.hand]));
    const counts = shownCounts();
    const picked = shownPicked();
    return (
        <div
            className={`${EDITOR_BAR} text-body text-text touch:z-30 pointer-events-auto absolute top-[calc(var(--field-top-inset,0px)+12px)] left-1/2 z-10 w-max max-w-[calc(100%-112px)] -translate-x-1/2 gap-6 whitespace-nowrap`}
            ref={layerRef}
            data-testid="ripple-bar"
            data-field-layer="task"
        >
            <div className="flex flex-wrap items-center justify-center gap-6">
                {counts ? (
                    <WholeCounts counts={counts} />
                ) : picked ? (
                    <PickedCounts picked={picked} hint={!target?.ripple} />
                ) : (
                    <span className="px-4" data-testid="ripple-hint">
                        {target?.noneCan ? (
                            <T keyName="ripple.noneCan" />
                        ) : (
                            <T keyName="ripple.hint" />
                        )}
                    </span>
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

/** Whether a side pulled sends them off evenly, or by the pace of the hand */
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
    /** They are in no ripple yet, so pulling the box is the other thing to do */
    hint: boolean;
}) {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    return (
        <>
            {hint ? (
                <span className="px-4" data-testid="ripple-hint">
                    <T keyName="ripple.hintSelected" />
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
