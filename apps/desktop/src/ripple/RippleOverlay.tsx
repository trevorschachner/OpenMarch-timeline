/**
 * The Ripple tool on the field (docs/timeline/ui.md UI-29): the swipe, the count each performer
 * leaves on under their dot (as you swipe, on each one it has passed), and the bar with the only two
 * numbers a ripple has: counts apart, and counts each.
 */
import { useMemo, useSyncExternalStore, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { T, useTranslate } from "@tolgee/react";
import { MinusIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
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
    rippleWindows,
} from "@/timeline/moveRipple";
import {
    readSwipe,
    useRippleStore,
    type RippleDraft,
    type RippleTarget,
} from "./rippleStore";
import { canStepRipple, draftOf, shownCounts } from "./rippleCommands";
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
    const none = new Map<number, number>();
    if (!target) return none;
    const { ripple } = target;
    const start = ripple?.start ?? firstCount(target.box);
    const gap = draft?.gap ?? ripple?.gap ?? DEFAULT_RIPPLE.gap;
    const counts = draft?.counts ?? ripple?.counts ?? DEFAULT_RIPPLE.counts;
    let order: readonly (readonly number[])[];
    if (swipe) {
        const read = readSwipe(target, swipe, step, reach);
        if (!read) return none;
        order = read.steps.slice(0, read.passed).map((s) => s.ids);
    } else {
        if (!ripple) return none;
        // Uneven counts are shown as they are until a step evens them out
        if (!draft && ripple.gap === null) return ripple.leaves;
        order = ripple.order;
    }
    return new Map(
        [...rippleWindows(order, { start, gap, counts })].map(([id, w]) => [
            id,
            w.start,
        ]),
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
                        Math.abs(o.x - at.x) < countWidth(text) &&
                        Math.abs(o.y - y) < COUNT_HEIGHT,
                )
            )
                placed.push({ id, x: at.x, y, text });
        }
        return placed;
    }, [marchers, version, beats, boxes, view]);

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
                        fill="none"
                        className="stroke-accent"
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

/** What to do, and once they ripple, the two counts to change; Done for touch, which has no Escape */
function RippleBar({ target }: { target: RippleTarget | null }) {
    const layerRef = useFieldLayerRef<HTMLDivElement>();
    const { t } = useTranslate();
    // Read again as a count is stepped
    useRippleStore((s) => s.draft);
    const shown = shownCounts();
    return (
        <div
            className={`${EDITOR_BAR} text-body text-text touch:z-30 pointer-events-auto absolute top-[calc(var(--field-top-inset,0px)+12px)] left-1/2 z-10 -translate-x-1/2 gap-6 whitespace-nowrap`}
            ref={layerRef}
            data-testid="ripple-bar"
            data-field-layer="task"
        >
            {shown ? (
                <>
                    <Stepper
                        value={shown.gap}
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
                            params={{ count: shown.gap ?? 2 }}
                        />
                    </Stepper>
                    <Divider />
                    <Stepper
                        value={shown.counts}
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
                            params={{ count: shown.counts ?? 2 }}
                        />
                    </Stepper>
                    <Divider />
                    <IconButton
                        label={t("actions.ripple.remove")}
                        action="shapeRemoveLastPoint"
                        onClick={() => runAction("removeRipple")}
                        className="touch:min-h-44 touch:min-w-44"
                        testId="ripple-remove"
                    >
                        <TrashIcon size={14} />
                    </IconButton>
                </>
            ) : (
                <span className="px-4" data-testid="ripple-hint">
                    {target?.noneCan ? (
                        <T keyName="ripple.noneCan" />
                    ) : (
                        <T keyName="ripple.hint" />
                    )}
                </span>
            )}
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
    children: ReactNode;
}) {
    return (
        <span className="flex items-center gap-2" data-testid={testId}>
            <IconButton
                label={lessLabel}
                disabled={!canLess}
                onClick={() => runAction(less)}
                className="touch:min-h-44 touch:min-w-44"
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
                className="touch:min-h-44 touch:min-w-44"
                testId={`${testId}-more`}
            >
                <PlusIcon size={14} />
            </IconButton>
            <span className="pl-2">{children}</span>
        </span>
    );
}
