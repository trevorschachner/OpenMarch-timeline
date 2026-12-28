/**
 * The Ripple tool on the field (docs/timeline/ui.md UI-29): the swipe, the count each performer
 * leaves on under their dot (as you swipe, on each one it has passed), and the bar with a ripple's
 * numbers, or those of the performers picked from it.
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
import { fieldToElement, useFieldViewStore } from "@/field/three/fieldView";
import type { FieldMarchers } from "@/field/three/fieldMarchers";
import { ringReach } from "@/field/three/selectionRing";
import { sweepTolerance } from "@/pathways/orderSweep";
import { runAction } from "@/shortcuts/registry";
import type { ActionId } from "@/shortcuts/definitions";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import {
    countOn,
    DEFAULT_RIPPLE,
    firstCount,
    joinSteps,
    rippleWindows,
} from "@/timeline/moveRipple";
import {
    readCircle,
    readSwipe,
    useRippleStore,
    type RippleDraft,
    type RippleTarget,
} from "./rippleStore";
import {
    canShuffleRipple,
    canStepPicked,
    canStepRipple,
    draftOf,
    pickEveryone,
    shownCounts,
    shownPicked,
    togetherNow,
} from "./rippleCommands";
import { selectById } from "./rippleSelect";
import type { XY } from "./rippleSwipe";

const INK = "#1c1f26";
const COUNT_FONT = 11;
const COUNT_HEIGHT = 16;

/** The counts to show, by performer: the beat each leaves on */
function leavingBeats({
    target,
    swipe,
    draft,
    step,
    reach,
}: {
    target: RippleTarget | null;
    swipe: readonly XY[] | null;
    draft: RippleDraft | null;
    step: number;
    reach: number;
}): ReadonlyMap<number, number> {
    if (!target) return new Map();
    const { ripple } = target;
    if (!swipe || readCircle(target, swipe, step, reach)) {
        const now = new Map(
            [...target.windows]
                .filter(([, w]) => w.rippled)
                .map(([id, w]) => [id, w.start]),
        );
        for (const [id, w] of ripple?.windows ?? []) now.set(id, w.start);
        for (const [id, w] of draft?.windows ?? []) now.set(id, w.start);
        return now;
    }
    const read = readSwipe(target, swipe, step, reach);
    if (!read) return new Map();
    const passed = new Set(
        read.steps.slice(0, read.passed).flatMap((s) => s.ids),
    );
    const windows = rippleWindows(
        joinSteps(
            read.steps.map((s) => s.ids),
            togetherNow(target),
        ),
        {
            start: ripple?.start ?? firstCount(target.box),
            // Everyone in one step tells no gap, and a new order starts even
            gap:
                (ripple && ripple.order.length > 1 ? ripple.gap : null) ??
                DEFAULT_RIPPLE.gap,
            counts: ripple?.counts ?? DEFAULT_RIPPLE.counts,
        },
    );
    return new Map(
        [...windows]
            .filter(([id]) => passed.has(id))
            .map(([id, w]) => [id, w.start]),
    );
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
    const { on, target, swipe, draft: stepped } = useRippleStore();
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
        () =>
            leavingBeats({
                target,
                swipe,
                draft,
                step: stepPx,
                reach: sweepTolerance(stepPx, view.zoom),
            }),
        [target, swipe, draft, stepPx, view.zoom],
    );
    const counts = useMemo(() => {
        void version;
        const below = ringReach(view.zoom) * view.zoom + COUNT_HEIGHT / 2 + 3;
        const placed: { id: number; x: number; y: number; text: string }[] = [];
        for (const [id, p] of marchers.drawn([...beats.keys()])) {
            const at = fieldToElement(view, p.x, p.y);
            const text = String(countOn(beats.get(id)!, boxes));
            const y = at.y + below;
            // Too close together to read: the first of them speaks for the rest
            if (
                !placed.some(
                    (o) =>
                        Math.abs(o.x - at.x) <
                            (countWidth(o.text) + countWidth(text)) / 2 &&
                        Math.abs(o.y - y) < COUNT_HEIGHT,
                )
            )
                placed.push({ id, x: at.x, y, text });
        }
        return placed;
    }, [marchers, version, beats, boxes, view]);

    const circled =
        swipe !== null &&
        target !== null &&
        readCircle(target, swipe, stepPx, sweepTolerance(stepPx, view.zoom)) !==
            null;

    if (!on) return null;
    const drawn = swipe?.map((p) => fieldToElement(view, p.x, p.y));
    return (
        <>
            <svg
                className="pointer-events-none absolute inset-0 z-[5] h-full w-full"
                data-testid="ripple-overlay"
                fontFamily="Inter, system-ui, Arial, sans-serif"
            >
                {drawn && drawn.length > 1 && (
                    <polyline
                        points={drawn.map((p) => `${p.x},${p.y}`).join(" ")}
                        className={
                            circled
                                ? "stroke-accent fill-accent/15"
                                : "stroke-accent fill-none"
                        }
                        strokeWidth={3}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        data-testid="ripple-swipe"
                    />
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
            {!swipe && <RippleBar target={target} />}
        </>
    );
}

const countWidth = (text: string): number => 10 + text.length * 7;

/**
 * What to do; once they ripple, how many leave at a time, how far apart, and for how long; and for
 * those picked, the counts they leave and arrive on. Done for touch, which has no Escape.
 */
function RippleBar({ target }: { target: RippleTarget | null }) {
    const layerRef = useFieldLayerRef<HTMLDivElement>();
    const { t } = useTranslate();
    // Read again as a count is stepped, or others are picked
    useRippleStore(useShallow((s) => [s.draft, s.picked, s.plan]));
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

function PickedCounts({
    picked,
    hint,
}: {
    picked: NonNullable<ReturnType<typeof shownPicked>>;
    /** They are in no ripple yet, so a swipe is the other thing to do */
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
