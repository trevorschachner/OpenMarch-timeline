/**
 * The Ripple tool's bar (docs/timeline/ui.md UI-29). It shows only what fits the moment: how to draw a
 * ripple while there's none, then how far apart they leave and the counts in all, with the rest in its
 * options; and for those picked, the counts they leave and arrive on.
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import { useShallow } from "zustand/react/shallow";
import { T, useTranslate } from "@tolgee/react";
import { useQueryClient } from "@tanstack/react-query";
import { BackspaceIcon, EyeIcon, TrashIcon } from "@phosphor-icons/react";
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
import { fieldToElement, useFieldViewStore } from "@/field/three/fieldView";
import { Tip } from "@/components/ui/Tip";
import type { FieldMarchers } from "@/field/three/fieldMarchers";
import { runAction } from "@/shortcuts/registry";
import { isSightRipple } from "@/timeline/moveRipple";
import { idsToSweep } from "@/pathways/marcherOrderStore";
import {
    aboutAt,
    rippleSweepBegun,
    shownBox,
    useRippleStore,
    type RippleTarget,
} from "./rippleStore";
import {
    pickEveryone,
    shownAtOnce,
    shownCounts,
    shownPicked,
    shownSuggestion,
} from "./rippleCommands";
import { selectById } from "./rippleSelect";
import { cornersOf, knobOf } from "./rippleBox";
import type { XY } from "./rippleLoop";
import { KNOB_PX } from "./rippleMode";
import { placedLines } from "./RippleLines";
import { placedMeeting } from "./RippleMeeting";
import { RippleWayMenu, RippleWaySwitch } from "./RippleWays";
import { CountsOptions, RippleOptions } from "./RippleOptions";
import { PickedStepper, RippleStepper, TOUCH } from "./RippleStepper";

/**
 * The bar. Done is for touch, which has no Escape. As the shape's editor does, it sits beside what it's
 * about; with nobody yet, at the top of the field.
 */
export function RippleBar({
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
    return (
        <div
            className={`${EDITOR_BAR} text-body text-text touch:z-30 pointer-events-auto absolute z-10 w-max max-w-[calc(100%-24px)] flex-wrap justify-center gap-8 whitespace-nowrap ${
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
            <About target={target} />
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

/** What the bar has for what the tool is about now */
function About({ target }: { target: RippleTarget | null }) {
    // The first press makes those in no ripple one. The bar stays as it is till their counts are put
    // away, so the button under the pointer does too
    const [settingCounts, setSettingCounts] = useState(false);
    if (rippleSweepBegun())
        return (
            <>
                <RippleWaySwitch className={TOUCH} />
                <Divider />
                <Drawing />
            </>
        );
    if (shownCounts()) return <WholeRipple />;
    const picked = shownPicked();
    if (picked && target?.ripple && !settingCounts)
        return <Picked count={picked.count} />;
    return (
        <>
            <RippleWaySwitch className={TOUCH} />
            <Divider />
            {shownSuggestion() ? (
                <Suggested />
            ) : picked ? (
                <>
                    <SelectedHint alone={picked.count === 1} />
                    <CountsOptions onOpen={setSettingCounts} />
                </>
            ) : (
                <Hint target={target} />
            )}
        </>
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

/** What the next drag does with those selected, in no ripple yet; one alone has only counts to set */
function SelectedHint({ alone }: { alone: boolean }) {
    const { way, shape } = useRippleStore(
        useShallow((s) => ({
            way: s.way,
            shape: s.drawn?.outline !== undefined,
        })),
    );
    return (
        <span className="px-4" data-testid="ripple-hint">
            {alone ? (
                <T keyName="ripple.hintOne" />
            ) : way === "shape" && !shape ? (
                <T keyName="ripple.hintShapeSelected" />
            ) : way === "point" ? (
                <T keyName="ripple.hintPoint" />
            ) : way === "order" ? (
                <T keyName="ripple.hintOrder" />
            ) : (
                <T keyName="ripple.hintSelected" />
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

/** Nobody selected ripples yet, and Order has one to go in: it can be taken as it is */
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

/**
 * A whole ripple. Set how far apart they leave, and it takes the counts it needs; set the counts in
 * all, and how far apart follows. Everything else is in its options.
 */
function WholeRipple() {
    const { t } = useTranslate();
    // Leaving together, there's nobody to see go
    const sight =
        isSightRipple(shownCounts()?.gap ?? null) && shownAtOnce() !== "leave";
    return (
        <>
            <RippleWayMenu className={TOUCH} />
            <Divider />
            <span className="flex items-center gap-4">
                <RippleStepper which="gap">
                    <T keyName="ripple.apart" />
                </RippleStepper>
                {sight && (
                    <Tip label={t("ripple.sight")} hint={t("ripple.sightTip")}>
                        <span
                            tabIndex={0}
                            role="img"
                            aria-label={t("ripple.sight")}
                            className="text-text-subtitle"
                            data-testid="ripple-sight"
                        >
                            <EyeIcon size={16} />
                        </span>
                    </Tip>
                )}
            </span>
            <Divider />
            <RippleStepper which="inAll">
                <T keyName="ripple.inAll" />
            </RippleStepper>
            <Divider />
            <span className="flex items-center gap-2">
                <RippleOptions />
                <RemoveButton label={t("actions.ripple.remove")} />
            </span>
        </>
    );
}

/** Those picked from a ripple: how many, their counts, and the way back to all of it */
function Picked({ count }: { count: number }) {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    return (
        <>
            <RippleWayMenu className={TOUCH} />
            <Divider />
            <span className="px-4" data-testid="ripple-picked">
                <T keyName="ripple.picked" params={{ count }} />
            </span>
            <Divider />
            <PickedCounts />
            <Divider />
            <span className="flex items-center gap-2">
                <RemoveButton label={t("ripple.removePicked")} />
                <IconButton
                    label={t("ripple.everyoneTip")}
                    onClick={() =>
                        void pickEveryone((ids) => selectById(queryClient, ids))
                    }
                    className={`${TOUCH} px-6`}
                    testId="ripple-everyone"
                >
                    {t("ripple.everyone")}
                </IconButton>
            </span>
        </>
    );
}

function PickedCounts() {
    return (
        <>
            <PickedStepper which="leave">
                <T keyName="ripple.leaveOn" />
            </PickedStepper>
            <Divider />
            <PickedStepper which="arrive">
                <T keyName="ripple.arriveOn" />
            </PickedStepper>
        </>
    );
}

function RemoveButton({ label }: { label: string }) {
    return (
        <IconButton
            label={label}
            action="shapeRemoveLastPoint"
            onClick={() => runAction("removeRipple")}
            className={TOUCH}
            testId="ripple-remove"
        >
            <TrashIcon size={16} />
        </IconButton>
    );
}
