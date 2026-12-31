/**
 * The Ripple tool's actions (docs/timeline/ui.md UI-29), and what keeps it reading the show while
 * it's on. Ripple (I) turns it on and off; its counts, Shuffle and Remove ripple are
 * actions too, so the bar on the field, the palette and the keys run the same thing.
 */
import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import {
    readRippleBox,
    readRippleCandidates,
    readRippleMove,
} from "@/db-functions/moveRipple";
import { subscribeHistoryChanges } from "@/db-functions/history";
import {
    followRememberedOrder,
    readOrderForms,
} from "@/db-functions/rememberedOrder";
import { followSource } from "@/db-functions/timelineTrailDrag";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import type { ActionId } from "@/shortcuts/definitions";
import { useActionHandler } from "@/shortcuts/useActionHandler";
import {
    displayedBeat,
    selectedStoredTimeline,
    useTimelineSelectionStore,
    type PageBox,
} from "@/stores/TimelineSelectionStore";
import { editingPositionAt } from "@/timeline/timelineIsolationPlan";
import type { CountGrid } from "@/timeline/countGrid";
import { firstCount } from "@/timeline/moveRipple";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import {
    makeRoomForOrderSweep,
    orderSweepBlocked,
} from "@/pathways/orderSweepRoom";
import { cancelOrderSweep } from "@/pathways/marcherOrderStore";
import { usePathPenStore } from "@/pathways/pathPenStore";
import {
    closeRipple,
    editWindow,
    openRipple,
    readingRipple,
    rippleSweepBegun,
    setRippleTarget,
    setRippleWay,
    useRippleStore,
    type RippleTarget,
    type ShownRipple,
    type RippleWay,
} from "./rippleStore";
import {
    canRemoveRipple,
    canGoAtOnce,
    canGoEachLine,
    canGoFromBothEnds,
    canReverseRipple,
    canShuffleRipple,
    canStepRipple,
    canGoInWaves,
    canRepeatRipple,
    goesInWaves,
    repeatRipple,
    toggleWaves,
    canStepPicked,
    dropRippleDraft,
    goesFromBothEnds,
    removeShownRipple,
    reverseRipple,
    rippleInOrder,
    rippleReach,
    LEVEL_STEPS,
    shownAtOnce,
    shownSuggestion,
    shuffleRipple,
    stepPicked,
    stepRipple,
    toggleAtOnce,
    shownLines,
    toggleBothEnds,
    toggleEachLine,
    writeRippleDraft,
    type PickedCount,
    type RippleCount,
} from "./rippleCommands";
import type { XY } from "./rippleLoop";
import { alongCurve } from "./bothEnds";
import { linesOf } from "./eachLine";
import { boxRound, sweepFrom, sweepSteps } from "./rippleBox";
import { selectById } from "./rippleSelect";
import {
    dropRippleSweep,
    keepRippleSweep,
    syncRippleSweep,
    unpickLastInRippleSweep,
} from "./rippleSweep";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { useShallow } from "zustand/react/shallow";

/** The page the edit window ends in: the one its performers ripple on; `null` at home */
export const ripplePageNow = (): PageBox | null => {
    const { selection, pageBoxes } = useTimelineSelectionStore.getState();
    if (selection.kind !== "range") return null;
    const { end } = selection;
    return pageBoxes.find((b) => b.start < end && end <= b.end) ?? null;
};

/**
 * The beat the field shows while the tool is on and nothing plays, or `null` for the playhead's: at
 * the page's flag, where its performers leave from, so the box is drawn over the form that goes.
 */
export function rippleHold(): number | null {
    const { playheadBeat } = useTimelineSelectionStore.getState();
    const page = ripplePageNow();
    return page && playheadBeat === page.end ? firstCount(page) : null;
}

/** How long the page's first count lasts, in ms: what performers set off at as a side is pulled */
export function rippleCountMs(
    grid: Pick<CountGrid, "timeAtBeat"> | undefined,
): number {
    const page = ripplePageNow();
    if (!page || !grid) return USUAL_COUNT_MS;
    const beat = firstCount(page);
    const ms = (grid.timeAtBeat(beat + 1) - grid.timeAtBeat(beat)) * 1000;
    return ms > 0 ? ms : USUAL_COUNT_MS;
}

/** A count at 120 beats a minute */
const USUAL_COUNT_MS = 500;

/**
 * Who would go when, for performers `ids` in no ripple yet: the order they have on the page's move
 * (Follow's, DL-34), else along the line, arc, ring or curve they stand in, else file by file from
 * the left.
 */
async function suggestedOrder(
    ids: readonly number[],
    at: ReadonlyMap<number, XY>,
    box: PageBox,
): Promise<number[][] | null> {
    if (ids.length < 2) return null;
    const known = followRememberedOrder(
        await readOrderForms(db, ids),
        ids,
        box.start,
        box.end,
    );
    if (known?.length === ids.length) return known.map((id) => [id]);
    const stand = ids.map((id) => at.get(id)!);
    const line =
        followSource(stand.map(({ x, y }) => [x, y]))?.order ??
        alongCurve(stand);
    if (line) return line.map((i) => [ids[i]!]);
    const round = boxRound(stand, 0)!;
    return sweepSteps(
        sweepFrom(round, "left"),
        new Map(ids.map((id) => [id, at.get(id)!])),
        rippleReach().step * LEVEL_STEPS,
    );
}

/** Reads what the tool is about, for the performers selected (`selected`, none: everyone) */
export async function readRippleTarget(
    selected: readonly number[],
): Promise<RippleTarget | null> {
    const state = useTimelineSelectionStore.getState();
    const resolver = useTimelineResolverStore.getState().resolver;
    // A ripple's own clip selected: the page it's on, wherever it ends
    const move = selectedStoredTimeline(state);
    const own = move && (await readRippleBox(db, move.id));
    const box = own
        ? state.pageBoxes.find((b) => b.start === own.start)
        : ripplePageNow();
    if (!box || !resolver) return null;
    const candidates = await readRippleCandidates(db, box);
    // A ripple that plays goes back to where the field is held, or to the playhead
    const beat =
        rippleHold() ??
        (state.playback ? state.playheadBeat : displayedBeat(state));
    const at = new Map<number, XY>();
    const to = new Map<number, XY>();
    /** Those in a ripple who can't be rippled now, as they're locked */
    const standing = new Map<number, XY>();
    for (const { marcherId, blocked, end, rippled } of candidates.values()) {
        if (blocked !== null && !rippled) continue;
        try {
            const [x, y] = editingPositionAt(resolver, marcherId, beat);
            if (blocked !== null) {
                standing.set(marcherId, { x, y });
                continue;
            }
            const [toX, toY] = editingPositionAt(resolver, marcherId, end);
            at.set(marcherId, { x, y });
            to.set(marcherId, { x: toX, y: toY });
        } catch {
            // Not in the show at this beat
        }
    }
    const ids = selected.filter((id) => at.has(id));
    const rippled = new Set(
        (selected.length > 0 ? ids : [...at.keys()]).flatMap((id) => {
            const c = candidates.get(id)!;
            return c.rippled ? [c.timelineId] : [];
        }),
    );
    const onPage = new Set(
        [...candidates.values()].flatMap((c) =>
            c.rippled ? [c.timelineId] : [],
        ),
    );
    const only = async (
        timelineIds: ReadonlySet<number>,
    ): Promise<ShownRipple | null> => {
        const [timelineId, another] = [...timelineIds];
        if (timelineId === undefined || another !== undefined) return null;
        const read = await readRippleMove(db, timelineId);
        return read && { ...read, timelineId };
    };
    const ripple = await only(rippled);
    // Everyone in it, the locked too: left out, they'd be left behind by what is made of it
    const inIt = new Map(
        [...(ripple?.windows.keys() ?? [])].flatMap((id) => {
            const p = at.get(id) ?? standing.get(id);
            return p ? [[id, p] as const] : [];
        }),
    );
    const asked = selected.length > 0 ? selected : [...candidates.keys()];
    return {
        box,
        at,
        to,
        ids,
        noneCan: selected.length > 0 && ids.length === 0,
        longer:
            (selected.length > 0 ? ids.length : at.size) === 0 &&
            asked.some((id) => candidates.get(id)?.blocked === "longer"),
        ripple,
        suggested: ripple ? null : await suggestedOrder(ids, at, box),
        along: ripple
            ? await suggestedOrder([...inIt.keys()], inIt, box)
            : null,
        lines: ripple ? linesOf(inIt) : null,
        join: await only(onPage),
        windows: new Map(
            [...candidates].map(([id, { start, end, rippled }]) => [
                id,
                { start, end, rippled },
            ]),
        ),
    };
}

/** Why Ripple can't open here, or `null` when it can */
const useRippleRefusal = (): string | null => {
    const ready = useTimelineResolverStore((s) => s.status === "ready");
    const onPage = useTimelineSelectionStore((s) => s.selection.kind);
    const drawing = usePathPenStore((s) => orderSweepBlocked(s.session));
    if (!ready) return "";
    if (onPage !== "range")
        return tolgee.t(
            "ripple.refuseHome",
            "Go to a page: performers ripple on their way to it",
        );
    return drawing;
};

function openIt(): void {
    cancelOrderSweep();
    // An open shape tool or path would hide it
    if (makeRoomForOrderSweep()) openRipple();
}

/** One of the ways to draw a ripple, picked like a kind of shape: again, it puts the tool away */
function useWay(
    action: ActionId,
    way: RippleWay,
    refusal: string | null,
): void {
    const on = useRippleStore((s) => s.on);
    const current = useRippleStore((s) => s.way);
    useActionHandler(
        action,
        () => {
            const now = useRippleStore.getState();
            if (now.on && now.way === way) {
                finishRipple();
                return;
            }
            setRippleWay(way);
            if (!now.on) openIt();
        },
        {
            enabled: on || refusal === null,
            disabledReason: refusal || undefined,
            checked: on && current === way,
        },
    );
}

/** Ripple's actions, mounted with the editor's other handlers */
export function useRippleActions(): void {
    const on = useRippleStore((s) => s.on);
    const refusal = useRippleRefusal();
    useActionHandler(
        "ripple",
        () => {
            if (useRippleStore.getState().on) {
                finishRipple();
                return;
            }
            openIt();
        },
        {
            enabled: on || refusal === null,
            disabledReason: refusal || undefined,
            checked: on,
        },
    );
    useWay("rippleBox", "box", refusal);
    useWay("rippleShape", "shape", refusal);
    useWay("ripplePoint", "point", refusal);
    useWay("rippleOrder", "order", refusal);
    useFollowShow(on);
    useOrderDrawn();
    useEffect(() => () => void closeRipple(), []);
}

/** Opens Set order's sweep for the performers read while Order is on, and keeps it to them */
function useOrderDrawn(): void {
    const { on, way, target, draft, plan, picked } = useRippleStore(
        useShallow(({ on, way, target, draft, plan, picked }) => ({
            on,
            way,
            target,
            draft,
            plan,
            picked,
        })),
    );
    useEffect(syncRippleSweep, [on, way, target, draft, plan, picked]);
    const isPlaying = useIsPlayingStore((s) => s.isPlaying);
    useEffect(() => {
        if (isPlaying) dropRippleSweep();
    }, [isPlaying]);
}

/** Puts the tool away, keeping a count just stepped */
export function finishRipple(): void {
    void writeRippleDraft();
    closeRipple();
}

/** Reads the tool's target again whenever the show, the page or the selection changes */
function useFollowShow(on: boolean): void {
    const selected = useSelectedMarchers()?.selectedMarchers;
    const key = (selected ?? []).map((m) => m.id).join(",");
    const selection = useTimelineSelectionStore((s) => s.selection);
    const beat = useTimelineSelectionStore((s) => s.playheadBeat);
    const cursor = useTimelineSelectionStore((s) =>
        s.playback ? null : s.cursorBeat,
    );
    const boxes = useTimelineSelectionStore((s) => s.pageBoxes);
    const version = useTimelineResolverStore((s) => s.version);
    const windowTimelineId = useTimelineSelectionStore(
        (s) => s.windowTimelineId,
    );
    useEffect(() => {
        useTimelineSelectionStore
            .getState()
            .holdField(on ? rippleHold() : null);
    }, [on, selection, beat, boxes]);
    useEffect(
        () => () => useTimelineSelectionStore.getState().holdField(null),
        [],
    );
    /** What the last read was about, and the show it read */
    const last = useRef<string | null>(null);
    const lastVersion = useRef(version);
    useEffect(() => {
        if (!on) {
            last.current = null;
            return;
        }
        // Home has nothing to ripple
        if (selection.kind !== "range") {
            finishRipple();
            return;
        }
        let current = true;
        const about = [editWindow(), windowTimelineId, key].join("|");
        if (about !== last.current || version !== lastVersion.current)
            readingRipple(last.current !== null && about !== last.current);
        last.current = about;
        lastVersion.current = version;
        const read = () =>
            void readRippleTarget(key === "" ? [] : key.split(",").map(Number))
                .then((target) => {
                    if (current) setRippleTarget(target);
                })
                .catch((e: unknown) => {
                    console.error("Couldn't read who can ripple", e);
                    // Nothing waits for a read that failed
                    if (current) setRippleTarget(null);
                });
        read();
        const stop = subscribeHistoryChanges(read);
        return () => {
            current = false;
            stop();
        };
    }, [on, key, selection, windowTimelineId, beat, cursor, boxes, version]);
}

/**
 * The keys Ripple takes while it's on, over everything else: Escape and Enter put it away, Delete
 * takes the ripple out. With an order begun they are Set order's: Escape drops it, Enter keeps it
 * and Backspace takes back the last pick. Undo undoes the last ripple as any other edit, unless a count was just
 * stepped and isn't written yet.
 */
export function RippleKeys() {
    const rippled = useRippleStore(() => canRemoveRipple());
    const stepping = useRippleStore(
        (s) => s.draft !== null && s.draft !== s.writing,
    );
    const done = { label: tolgee.t("ripple.done", "Finish rippling") };
    const queryClient = useQueryClient();
    const drawing = useRippleStore(() => rippleSweepBegun());
    useActionHandler(
        "cancelAlignmentUpdates",
        () => void (dropRippleSweep() || finishRipple()),
        done,
    );
    useActionHandler(
        "applyShape",
        () =>
            rippleSweepBegun()
                ? void keepRippleSweep((ids) => selectById(queryClient, ids))
                : finishRipple(),
        done,
    );
    useActionHandler(
        "shapeRemoveLastPoint",
        () => void (unpickLastInRippleSweep() || removeShownRipple()),
        {
            enabled: rippled || drawing,
            label: drawing
                ? tolgee.t("pathways.order.removeLast", "Remove last pick")
                : tolgee.t("actions.ripple.remove", "Remove ripple"),
        },
    );
    useActionHandler("removeRipple", () => void removeShownRipple(), {
        enabled: rippled,
    });
    useStep("rippleMoreTogether", "together", 1);
    useStep("rippleFewerTogether", "together", -1);
    useStep("rippleMoreApart", "gap", 1);
    useStep("rippleLessApart", "gap", -1);
    useStep("rippleMoreCounts", "counts", 1);
    useStep("rippleFewerCounts", "counts", -1);
    useStep("rippleMoreInAll", "inAll", 1);
    useStep("rippleFewerInAll", "inAll", -1);
    useStep("rippleMoreInWave", "every", 1);
    useStep("rippleFewerInWave", "every", -1);
    usePickedStep("rippleLeaveLater", "leave", 1);
    usePickedStep("rippleLeaveSooner", "leave", -1);
    usePickedStep("rippleArriveLater", "arrive", 1);
    usePickedStep("rippleArriveSooner", "arrive", -1);
    useActionHandler("shuffleRipple", () => shuffleRipple(), {
        enabled: () => canShuffleRipple(),
    });
    useActionHandler("reverseRipple", () => reverseRipple(), {
        enabled: () => canReverseRipple(),
    });
    const each = useRippleStore(() => shownLines() !== null);
    useActionHandler("rippleEachLine", toggleEachLine, {
        enabled: () => canGoEachLine(),
        checked: each,
    });
    const waves = useRippleStore(() => goesInWaves());
    useActionHandler("rippleWaves", toggleWaves, {
        enabled: () => canGoInWaves(),
        checked: waves,
    });
    useActionHandler(
        "rippleNextPage",
        () => void repeatRipple((ids) => selectById(queryClient, ids)),
        { enabled: () => canRepeatRipple() },
    );
    const both = useRippleStore(() => goesFromBothEnds());
    useActionHandler("rippleBothEnds", toggleBothEnds, {
        enabled: () => canGoFromBothEnds(),
        checked: both,
    });
    const atOnce = useRippleStore(() => shownAtOnce());
    useActionHandler("rippleLeaveTogether", () => toggleAtOnce("leave"), {
        enabled: () => canGoAtOnce(),
        checked: atOnce === "leave",
    });
    useActionHandler("rippleArriveTogether", () => toggleAtOnce("arrive"), {
        enabled: () => canGoAtOnce(),
        checked: atOnce === "arrive",
    });
    useActionHandler(
        "rippleInOrder",
        () => void rippleInOrder((ids) => selectById(queryClient, ids)),
        { enabled: () => shownSuggestion() !== null },
    );
    return stepping ? <RippleDraftKeys /> : null;
}

const useStep = (action: ActionId, which: RippleCount, by: 1 | -1): void =>
    useActionHandler(action, () => stepRipple(which, by), {
        enabled: () => canStepRipple(which, by),
    });

const usePickedStep = (
    action: ActionId,
    which: PickedCount,
    by: 1 | -1,
): void =>
    useActionHandler(action, () => stepPicked(which, by), {
        enabled: () => canStepPicked(which, by),
    });

function RippleDraftKeys(): null {
    useActionHandler("performUndo", () => void dropRippleDraft());
    return null;
}

/** Who stays in focus while everyone else fades: the performers selected; none: nobody fades */
export const useRippleFocus = (): readonly number[] | null => {
    const ids = useRippleStore((s) => s.target?.ids ?? null);
    return ids && ids.length > 0 ? ids : null;
};
