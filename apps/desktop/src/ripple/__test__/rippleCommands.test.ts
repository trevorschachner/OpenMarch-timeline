import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    closeRipple,
    openRipple,
    setRippleTarget,
    useRippleStore,
    type RippleTarget,
} from "../rippleStore";
import {
    dropRippleDraft,
    RIPPLE_DRAFT_MS,
    shownCounts,
    stepRipple,
} from "../rippleCommands";

const { rippleMoves } = vi.hoisted(() => ({ rippleMoves: vi.fn() }));
vi.mock("@/db-functions/moveRipple", () => ({
    rippleMoves,
    removeRipple: vi.fn(),
}));
vi.mock("@/global/database/db", async (original) => ({
    ...(await original<object>()),
    db: {},
}));
vi.mock("@/shortcuts/handlers/historyQueue", () => ({
    queueHistoryStep: (step: () => Promise<unknown>) => step(),
}));
vi.mock("@/timeline/timelineStore", async (original) => ({
    ...(await original<object>()),
    timelineResolverSettled: () => Promise.resolve(),
}));

/** The tool on ripple `timelineId`, of performers `ids` leaving from `start` */
const onRipple = (
    timelineId: number,
    start: number,
    ids: readonly number[],
): RippleTarget => ({
    box: { start, end: start + 8 } as RippleTarget["box"],
    at: new Map(),
    ids: [],
    noneCan: false,
    ripple: {
        timelineId,
        order: ids.map((id) => [id]),
        leaves: new Map(),
        start,
        end: start + 8,
        gap: 1,
        counts: 4,
    },
});

describe("stepping a ripple's counts", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        rippleMoves.mockReset().mockResolvedValue({
            timelineId: 1,
            marcherIds: [1],
            ripple: { start: 9, end: 17 },
        });
        openRipple();
        setRippleTarget(onRipple(1, 9, [1, 2]));
    });
    afterEach(() => {
        dropRippleDraft();
        closeRipple();
        vi.useRealTimers();
    });

    it("writes several presses as one", async () => {
        stepRipple("counts", 1);
        stepRipple("counts", 1);
        expect(shownCounts()).toMatchObject({ gap: 1, counts: 6 });
        await vi.advanceTimersByTimeAsync(RIPPLE_DRAFT_MS);
        expect(rippleMoves).toHaveBeenCalledTimes(1);
        expect(rippleMoves.mock.lastCall![0]).toMatchObject({
            order: [[1], [2]],
            timing: { start: 9, gap: 1, counts: 6 },
        });
        expect(useRippleStore.getState().draft).toBeNull();
    });

    it("writes them to the ripple they were stepped for, after going to another", async () => {
        stepRipple("counts", 1);
        setRippleTarget(onRipple(2, 17, [3, 4]));
        expect(shownCounts()).toMatchObject({ counts: 4 });
        await vi.advanceTimersByTimeAsync(RIPPLE_DRAFT_MS);
        expect(rippleMoves.mock.calls.map(([args]) => args)).toMatchObject([
            { box: { start: 9 }, order: [[1], [2]], timing: { counts: 5 } },
        ]);
        expect(useRippleStore.getState().draft).toBeNull();
    });

    it("keeps both when the next ripple's are stepped before the first's are written", async () => {
        stepRipple("counts", 1);
        setRippleTarget(onRipple(2, 17, [3, 4]));
        stepRipple("gap", 1);
        await vi.advanceTimersByTimeAsync(RIPPLE_DRAFT_MS);
        expect(rippleMoves.mock.calls.map(([args]) => args)).toMatchObject([
            { box: { start: 9 }, timing: { gap: 1, counts: 5 } },
            { box: { start: 17 }, timing: { gap: 2, counts: 4 } },
        ]);
    });
});
