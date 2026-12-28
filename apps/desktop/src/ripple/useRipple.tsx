/**
 * The Ripple tool's actions (docs/timeline/ui.md UI-29), and what keeps it reading the show while
 * it's on. Ripple (I) turns it on and off; its counts, Shuffle and Remove ripple are actions too, so
 * the bar on the field, the palette and the keys run the same thing.
 */
import { useEffect, useRef } from "react";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import {
    readRippleBox,
    readRippleCandidates,
    readRippleMove,
} from "@/db-functions/moveRipple";
import { subscribeHistoryChanges } from "@/db-functions/history";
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
    setRippleTarget,
    useRippleStore,
    type RippleTarget,
    type ShownRipple,
} from "./rippleStore";
import {
    canRemoveRipple,
    canShuffleRipple,
    canStepRipple,
    canStepPicked,
    dropRippleDraft,
    removeShownRipple,
    shuffleRipple,
    stepPicked,
    stepRipple,
    writeRippleDraft,
    type PickedCount,
    type RippleCount,
} from "./rippleCommands";
import type { XY } from "./rippleSwipe";

/** The page the edit window ends in: the one its performers ripple on; `null` at home */
export const ripplePageNow = (): PageBox | null => {
    const { selection, pageBoxes } = useTimelineSelectionStore.getState();
    if (selection.kind !== "range") return null;
    const { end } = selection;
    return pageBoxes.find((b) => b.start < end && end <= b.end) ?? null;
};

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
    // A ripple that plays goes back to the playhead, where the next swipe is drawn
    const beat = state.playback ? state.playheadBeat : displayedBeat(state);
    const at = new Map<number, XY>();
    for (const { marcherId, blocked } of candidates.values()) {
        if (blocked !== null) continue;
        try {
            const [x, y] = editingPositionAt(resolver, marcherId, beat);
            at.set(marcherId, { x, y });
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
    return {
        box,
        at,
        ids,
        noneCan: selected.length > 0 && ids.length === 0,
        ripple: await only(rippled),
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
            cancelOrderSweep();
            // An open shape tool or path would hide it
            if (makeRoomForOrderSweep()) openRipple();
        },
        {
            enabled: on || refusal === null,
            disabledReason: refusal || undefined,
            checked: on,
        },
    );
    useFollowShow(on);
    useEffect(() => () => void closeRipple(), []);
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
 * takes the ripple out. Undo undoes the last ripple as any other edit, unless a count was just
 * stepped and isn't written yet.
 */
export function RippleKeys() {
    const rippled = useRippleStore(() => canRemoveRipple());
    const stepping = useRippleStore(
        (s) => s.draft !== null && s.draft !== s.writing,
    );
    const done = { label: tolgee.t("ripple.done", "Finish rippling") };
    useActionHandler("cancelAlignmentUpdates", () => finishRipple(), done);
    useActionHandler("applyShape", () => finishRipple(), done);
    useActionHandler("shapeRemoveLastPoint", () => void removeShownRipple(), {
        enabled: rippled,
        label: tolgee.t("actions.ripple.remove", "Remove ripple"),
    });
    useActionHandler("removeRipple", () => void removeShownRipple(), {
        enabled: rippled,
    });
    useStep("rippleMoreTogether", "together", 1);
    useStep("rippleFewerTogether", "together", -1);
    useStep("rippleMoreApart", "gap", 1);
    useStep("rippleLessApart", "gap", -1);
    useStep("rippleMoreCounts", "counts", 1);
    useStep("rippleFewerCounts", "counts", -1);
    usePickedStep("rippleLeaveLater", "leave", 1);
    usePickedStep("rippleLeaveSooner", "leave", -1);
    usePickedStep("rippleArriveLater", "arrive", 1);
    usePickedStep("rippleArriveSooner", "arrive", -1);
    useActionHandler("shuffleRipple", () => shuffleRipple(), {
        enabled: () => canShuffleRipple(),
    });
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
