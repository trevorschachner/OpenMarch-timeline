import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    closeRipple,
    openRipple,
    setRipplePicked,
    setRippleTarget,
    setRippleWay,
    useRippleStore,
    type RipplePull,
    type RippleTarget,
    type RippleThread,
} from "../rippleStore";
import { boxRound, sweepFrom } from "../rippleBox";
import {
    canReverseRipple,
    canStepPicked,
    canStepRipple,
    dropRippleDraft,
    finishRippleDrag,
    pickByTap,
    pickEveryone,
    pullByHand,
    pullSteady,
    reverseRipple,
    RIPPLE_DRAFT_MS,
    rippleByThread,
    rippleInOrder,
    shownCounts,
    shownPicked,
    shownSuggestion,
    shownThread,
    shuffleRipple,
    stepPicked,
    stepRipple,
    writeRippleDraft,
} from "../rippleCommands";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { groupsOf, readRipple, rippleWindows } from "@/timeline/moveRipple";
import type { RippleWindow } from "@/timeline/moveRipple";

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

type Windows = ReadonlyMap<number, RippleWindow>;

/** The tool on ripple `timelineId` with these counts, about `ids` (none: everyone) */
const onWindows = (
    timelineId: number,
    start: number,
    windows: Windows,
    ids: readonly number[] = [],
): RippleTarget => {
    const ripple =
        windows.size === 0
            ? null
            : {
                  ...readRipple(
                      [...windows].map(([marcherId, w]) => ({
                          marcherId,
                          ...w,
                      })),
                  )!,
                  timelineId,
              };
    return {
        box: { start, end: start + 16 } as RippleTarget["box"],
        at: new Map(
            Array.from({ length: 8 }, (_, i) => [i + 1, { x: i * 40, y: 0 }]),
        ),
        to: new Map(),
        ids,
        noneCan: false,
        suggested: null,
        ripple:
            ripple && (ids.length === 0 || ids.some((id) => windows.has(id)))
                ? ripple
                : null,
        join: ripple,
        windows: new Map(
            Array.from({ length: 8 }, (_, i) => {
                const w = windows.get(i + 1);
                return [
                    i + 1,
                    {
                        ...(w ?? { start, end: start + 16 }),
                        rippled: w !== undefined,
                    },
                ];
            }),
        ),
    };
};

/** The tool on ripple `timelineId`, of performers `ids` a count apart, four each, from `start` */
const onRipple = (timelineId: number, start: number, ids: readonly number[]) =>
    onWindows(
        timelineId,
        start,
        rippleWindows(
            ids.map((id) => [id]),
            { start, gap: 1, counts: 4 },
        ),
    );

/** What was written last, as leave and arrive counts of the page from `start` */
const written = (start = 9) =>
    Object.fromEntries(
        [...(rippleMoves.mock.lastCall![0].windows as Windows)].map(
            ([id, w]) => [id, [w.start - start + 1, w.end - start + 1]],
        ),
    );

/** The left side pulled all the way over performers `ids`, who stand where `onWindows` has them */
const pull = (
    ids: readonly number[],
    over: Partial<RipplePull> = {},
): RipplePull => {
    const at = new Map(ids.map((id) => [id, { x: (id - 1) * 40, y: 0 }]));
    const box = boxRound([...at.values()], 20)!;
    const sweep = sweepFrom(box, "left");
    return {
        kind: "pull",
        shape: { box, at },
        side: "left",
        sweep,
        across: sweep.length,
        hits: new Map(ids.map((id) => [id, id * 1000])),
        began: 0,
        moved: 9000,
        hand: false,
        countMs: 500,
        ...over,
    };
};

const settle = () => vi.advanceTimersByTimeAsync(RIPPLE_DRAFT_MS);

describe("stepping a ripple's counts", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        rippleMoves.mockReset().mockResolvedValue({
            timelineId: 1,
            marcherIds: [1],
            ripple: { start: 9, end: 17, windows: new Map() },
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
        expect(written()).toEqual({ 1: [1, 7], 2: [2, 8] });
        expect(useRippleStore.getState().draft).toBeNull();
    });

    it("writes them to the ripple they were stepped for, after going to another", async () => {
        stepRipple("counts", 1);
        setRippleTarget(onRipple(2, 17, [3, 4]));
        expect(shownCounts()).toMatchObject({ counts: 4 });
        await vi.advanceTimersByTimeAsync(RIPPLE_DRAFT_MS);
        expect(rippleMoves).toHaveBeenCalledTimes(1);
        expect(rippleMoves.mock.lastCall![0].box.start).toBe(9);
        expect(written()).toEqual({ 1: [1, 6], 2: [2, 7] });
        expect(useRippleStore.getState().draft).toBeNull();
    });

    it("keeps both when the next ripple's are stepped before the first's are written", async () => {
        stepRipple("counts", 1);
        setRippleTarget(onRipple(2, 17, [3, 4]));
        stepRipple("gap", 1);
        await vi.advanceTimersByTimeAsync(RIPPLE_DRAFT_MS);
        expect(
            rippleMoves.mock.calls.map(([args]) => [
                args.box.start,
                args.windows,
            ]),
        ).toEqual([
            [9, rippleWindows([[1], [2]], { start: 9, gap: 1, counts: 5 })],
            [17, rippleWindows([[3], [4]], { start: 17, gap: 2, counts: 4 })],
        ]);
    });

    it("sends them by twos, and back to one by one, in the order they were", async () => {
        setRippleTarget(onRipple(1, 9, [4, 3, 2, 1]));
        stepRipple("together", 1);
        expect(shownCounts()).toMatchObject({ together: 2, gap: 1 });
        await settle();
        expect(written()).toEqual({
            4: [1, 5],
            3: [1, 5],
            2: [2, 6],
            1: [2, 6],
        });
        // As the show reads now: who was first of each two can't be told from it
        setRippleTarget(onWindows(1, 9, rippleMoves.mock.lastCall![0].windows));
        stepRipple("together", -1);
        await settle();
        expect(written()).toEqual({
            4: [1, 5],
            3: [2, 6],
            2: [3, 7],
            1: [4, 8],
        });
    });

    it("has no counts apart, and no more at a time, once everyone goes together", () => {
        setRippleTarget(onRipple(1, 9, [1, 2]));
        stepRipple("together", 1);
        expect(canStepRipple("together", 1)).toBe(false);
        expect(canStepRipple("gap", 1)).toBe(false);
        expect(canStepRipple("together", -1)).toBe(true);
    });

    it("shuffles who goes when, as many at a time and as far apart", async () => {
        const ids = [1, 2, 3, 4, 5, 6];
        setRippleTarget(
            onWindows(
                1,
                9,
                rippleWindows(
                    groupsOf(
                        ids.map((id) => [id]),
                        2,
                    ),
                    { start: 9, gap: 2, counts: 4 },
                ),
            ),
        );
        shuffleRipple(() => 0);
        expect(shownCounts()).toEqual({ together: 2, gap: 2, counts: 4 });
        await settle();
        const now = written();
        expect(Object.keys(now).map(Number)).toEqual(ids);
        expect(Object.values(now).sort((a, b) => a[0]! - b[0]!)).toEqual([
            [1, 5],
            [1, 5],
            [3, 7],
            [3, 7],
            [5, 9],
            [5, 9],
        ]);
        expect(now).not.toEqual({
            1: [1, 5],
            2: [1, 5],
            3: [3, 7],
            4: [3, 7],
            5: [5, 9],
            6: [5, 9],
        });
    });
});

describe("pulling the box", () => {
    /** What was written last, as the show would read it back */
    const landed = async (args: {
        order?: readonly (readonly number[])[];
        windows?: Windows;
    }) => {
        const windows =
            args.windows ??
            rippleWindows(args.order!, { start: 9, gap: 1, counts: 4 });
        return {
            timelineId: 1,
            marcherIds: [...windows.keys()],
            ripple: readRipple(
                [...windows].map(([marcherId, w]) => ({ marcherId, ...w })),
            )!,
        };
    };
    const asWritten = async (ids: readonly number[] = []) => {
        const { ripple } = await rippleMoves.mock.results.at(-1)!.value;
        setRippleTarget(onWindows(1, 9, ripple.windows, ids));
    };
    const select = vi.fn();

    beforeEach(() => {
        vi.useFakeTimers();
        rippleMoves.mockReset().mockImplementation(landed);
        select.mockReset();
        useTimelineSelectionStore.setState({
            selection: { kind: "range", start: 9, end: 25 },
        });
        setRippleWay("box");
        openRipple();
        setRippleTarget(onWindows(1, 9, new Map()));
    });
    afterEach(() => {
        dropRippleDraft();
        closeRipple();
        vi.useRealTimers();
    });

    it("draws the box over some first, who are then who it's about", async () => {
        const box = { left: 30, top: -30, right: 130, bottom: 30 };
        await finishRippleDrag({ kind: "box", box }, 10, select);
        expect(select).toHaveBeenLastCalledWith([2, 3, 4]);
        expect(useRippleStore.getState().drawn).toMatchObject({ box });
        expect(rippleMoves).not.toHaveBeenCalled();
        select.mockReset();
        const nobody = { left: 30, top: 60, right: 130, bottom: 90 };
        await finishRippleDrag({ kind: "box", box: nobody }, 10, select);
        expect(select).not.toHaveBeenCalled();
        expect(useRippleStore.getState().drawn).toMatchObject({ box });
    });

    it("takes in whoever a box touches the dot of, and reaches as far as they do", async () => {
        const [second, fourth] = [40, 120];
        const box = { left: second + 3, top: 1, right: fourth, bottom: 60 };
        await finishRippleDrag({ kind: "box", box }, 10, select);
        expect(select).toHaveBeenLastCalledWith([2, 3, 4]);
        expect(useRippleStore.getState().drawn).toMatchObject({
            box: { left: second, top: 0, right: fourth, bottom: 60 },
        });
    });

    it("takes a drag straight along a line for a box round it", async () => {
        const box = { left: 30, top: 2, right: 130, bottom: 4 };
        await finishRippleDrag({ kind: "box", box }, 10, select);
        expect(select).toHaveBeenLastCalledWith([2, 3, 4]);
        expect(useRippleStore.getState().drawn).toBeNull();
    });

    it("sends off whoever is in it as the side hits them, the rest too when let go early", async () => {
        const early = pull([1, 2, 3, 4], { hits: new Map([[1, 100]]) });
        await finishRippleDrag(early, 10, select);
        expect(rippleMoves.mock.lastCall![0].order).toEqual([
            [1],
            [2],
            [3],
            [4],
        ]);
        expect(select).toHaveBeenLastCalledWith([1, 2, 3, 4]);
        expect(useRippleStore.getState().swept?.side).toBe("left");
    });

    /** A line drawn through `ids`, half a second (a count) between them */
    const thread = (
        ids: readonly number[],
        over: Partial<RippleThread> = {},
    ): RippleThread => ({
        hits: new Map(ids.map((id, i) => [id, i * 500])),
        hand: false,
        countMs: 500,
        ...over,
    });
    const order = () => rippleMoves.mock.lastCall![0].order;

    it("goes in the order drawn through some, and only them when nobody was selected", async () => {
        setRippleWay("order");
        await rippleByThread(thread([5, 2, 7]), select);
        expect(order()).toEqual([[5], [2], [7]]);
        expect(select).toHaveBeenLastCalledWith([5, 2, 7]);
        await asWritten([5, 2, 7]);
        expect(shownThread()).toEqual({ order: [5, 2, 7], suggested: false });
        expect(shownCounts()).toEqual({ together: 1, gap: 1, counts: 4 });
        rippleMoves.mockClear();
        await rippleByThread(thread([3]), select);
        expect(rippleMoves).not.toHaveBeenCalled();
    });

    it("sends those selected it wasn't drawn through after them, in the order suggested", async () => {
        const target = onWindows(1, 9, new Map(), [1, 2, 3, 4, 5]);
        setRippleTarget({ ...target, suggested: [[5], [4], [3], [2], [1]] });
        await rippleByThread(thread([2, 3]), select);
        expect(order()).toEqual([[2], [3], [5], [4], [1]]);
    });

    it("starts a ripple over with those it goes through, as Set order does, as many at a time", async () => {
        const ids = [1, 2, 3, 4, 5, 6];
        await finishRippleDrag(pull(ids), 10, select);
        await asWritten(ids);
        stepRipple("together", 1);
        await vi.advanceTimersByTimeAsync(RIPPLE_DRAFT_MS);
        await asWritten(ids);
        await rippleByThread(thread([3, 6, 5]), select);
        expect(order()).toEqual([
            [3, 6],
            [5, 1],
            [2, 4],
        ]);
        await asWritten(ids);
        expect(shownCounts()).toMatchObject({ together: 2 });
    });

    it("takes the pace of the hand, and Steady evens it out in the same order", async () => {
        setRippleWay("order");
        pullByHand();
        const hits = new Map([
            [4, 0],
            [1, 1000],
            [3, 1500],
        ]);
        await rippleByThread(thread([], { hits, hand: true }), select);
        expect(written()).toEqual({ 4: [1, 5], 1: [3, 7], 3: [4, 8] });
        await asWritten([1, 3, 4]);
        expect(shownThread()?.order).toEqual([4, 1, 3]);
        pullSteady();
        await vi.advanceTimersByTimeAsync(RIPPLE_DRAFT_MS);
        expect(written()).toEqual({ 4: [1, 5], 1: [2, 6], 3: [3, 7] });
    });

    it("takes the order suggested, which is only there while orders are drawn", async () => {
        const target = {
            ...onWindows(1, 9, new Map(), [1, 2, 3]),
            suggested: [[3], [1], [2]],
        };
        setRippleTarget(target);
        expect(shownSuggestion()).toBeNull();
        expect(shownThread()).toBeNull();
        setRippleWay("order");
        expect(shownThread()).toEqual({ order: [3, 1, 2], suggested: true });
        await rippleInOrder(select);
        expect(order()).toEqual([[3], [1], [2]]);
        await asWritten([1, 2, 3]);
        expect(shownSuggestion()).toBeNull();
        expect(shownThread()).toEqual({ order: [3, 1, 2], suggested: false });
    });

    it("turns round, and back again, by twos of an odd number too", async () => {
        const ids = [1, 2, 3, 4, 5];
        await rippleByThread(thread(ids), select);
        await asWritten(ids);
        stepRipple("together", 1);
        await vi.advanceTimersByTimeAsync(RIPPLE_DRAFT_MS);
        const before = written();
        await asWritten(ids);
        expect(canReverseRipple()).toBe(true);
        reverseRipple();
        await vi.advanceTimersByTimeAsync(RIPPLE_DRAFT_MS);
        // 1 and 2 are still together, and last
        expect(written()).toEqual({
            5: [1, 5],
            4: [2, 6],
            3: [2, 6],
            2: [3, 7],
            1: [3, 7],
        });
        await asWritten(ids);
        reverseRipple();
        await vi.advanceTimersByTimeAsync(RIPPLE_DRAFT_MS);
        expect(written()).toEqual(before);
    });

    it("keeps a shape drawn round some, to pull its own edge across them", async () => {
        const points = [
            { x: 30, y: -30 },
            { x: 130, y: -30 },
            { x: 130, y: 30 },
            { x: 30, y: 30 },
            { x: 30, y: -28 },
        ];
        await finishRippleDrag({ kind: "loop", points }, 10, select);
        expect(select).toHaveBeenLastCalledWith([2, 3, 4]);
        const { drawn, picked } = useRippleStore.getState();
        expect(drawn?.outline?.length).toBeGreaterThanOrEqual(4);
        expect([...drawn!.at.keys()]).toEqual([2, 3, 4]);
        expect(picked).toBe("2,3,4");
        // Round one alone there is nothing to pull it over
        const one = points.map((p) => ({ x: p.x > 100 ? 50 : 30, y: p.y }));
        await finishRippleDrag({ kind: "loop", points: one }, 10, select);
        expect(select).toHaveBeenLastCalledWith([2]);
        expect(useRippleStore.getState().drawn).toBeNull();
    });

    it("keeps a box turned", async () => {
        const at = new Map([[1, { x: 0, y: 0 }]]);
        const box = { ...boxRound([...at.values()], 20)!, turn: 1 };
        await finishRippleDrag(
            { kind: "turn", shape: { box, at } },
            10,
            select,
        );
        expect(useRippleStore.getState().drawn).toMatchObject({
            box,
            on: "9:25",
        });
        expect(rippleMoves).not.toHaveBeenCalled();
    });

    it("does nothing when the side is put back before it hits anyone", async () => {
        await finishRippleDrag(pull([1, 2], { hits: new Map() }), 10, select);
        expect(rippleMoves).not.toHaveBeenCalled();
    });

    it("keeps three at a time when the same ripple is pulled again", async () => {
        const all = [1, 2, 3, 4, 5, 6];
        await finishRippleDrag(pull(all), 10, select);
        await asWritten();
        stepRipple("together", 1);
        stepRipple("together", 1);
        expect(shownCounts()).toMatchObject({ together: 3 });
        await settle();
        await asWritten();
        await finishRippleDrag(pull(all), 10, select);
        expect(rippleMoves.mock.lastCall![0].order).toEqual([
            [1, 2, 3],
            [4, 5, 6],
        ]);
    });

    it("goes by the pace of the hand with My speed, and Steady evens it out", async () => {
        const hits = new Map([
            [1, 1000],
            [2, 1100],
            [3, 3000],
            [4, 3500],
        ]);
        pullByHand();
        await finishRippleDrag(
            pull([1, 2, 3, 4], { hand: true, hits }),
            10,
            select,
        );
        expect(written()).toEqual({
            1: [1, 5],
            2: [1, 5],
            3: [5, 9],
            4: [6, 10],
        });
        await asWritten();
        expect(shownCounts()).toEqual({ together: null, gap: null, counts: 4 });
        // More counts each keeps the pace
        stepRipple("counts", 1);
        expect(shownCounts()).toMatchObject({ gap: null, counts: 5 });
        await settle();
        expect(written()).toEqual({
            1: [1, 6],
            2: [1, 6],
            3: [5, 10],
            4: [6, 11],
        });
        await asWritten();
        pullSteady();
        await settle();
        expect(useRippleStore.getState().hand).toBe(false);
        expect(written()).toEqual({
            1: [1, 6],
            2: [2, 7],
            3: [3, 8],
            4: [4, 9],
        });
    });
});

describe("Steady, after a pull by hand that came out even", () => {
    it("deals them out one by one in the order they were pulled", async () => {
        vi.useFakeTimers();
        const byTwos = rippleWindows(
            [
                [1, 2],
                [3, 4],
            ],
            { start: 9, gap: 4, counts: 4 },
        );
        rippleMoves.mockReset().mockResolvedValue({
            timelineId: 1,
            marcherIds: [1, 2, 3, 4],
            ripple: readRipple(
                [...byTwos].map(([marcherId, w]) => ({ marcherId, ...w })),
            ),
        });
        openRipple();
        setRippleTarget(onWindows(1, 9, new Map()));
        pullByHand();
        const hits = new Map([1, 1, 5, 5].map((c, i) => [i + 1, c * 500]));
        await finishRippleDrag(
            pull([1, 2, 3, 4], { hand: true, hits }),
            10,
            vi.fn(),
        );
        setRippleTarget(onWindows(1, 9, byTwos));
        expect(shownCounts()).toEqual({ together: 2, gap: 4, counts: 4 });
        pullSteady();
        expect(shownCounts()).toEqual({ together: 1, gap: 1, counts: 4 });
        // Steady already, it leaves what is set since alone
        stepRipple("gap", 1);
        pullSteady();
        expect(shownCounts()).toMatchObject({ gap: 2 });
        dropRippleDraft();
        closeRipple();
        vi.useRealTimers();
    });
});

describe("while counts are being written", () => {
    /** Lets the write under way land */
    let land: () => void;

    beforeEach(() => {
        vi.useFakeTimers();
        useTimelineSelectionStore.setState({
            selection: { kind: "range", start: 9, end: 25 },
        });
        rippleMoves.mockReset().mockImplementation(
            () =>
                new Promise((resolve) => {
                    land = () =>
                        resolve({
                            timelineId: 1,
                            marcherIds: [1, 2],
                            ripple: {
                                start: 9,
                                end: 17,
                                order: [[1], [2]],
                                windows: new Map(),
                            },
                        });
                }),
        );
        openRipple();
        setRippleTarget(onRipple(1, 9, [1, 2, 3, 4]));
    });
    afterEach(() => {
        dropRippleDraft();
        closeRipple();
        vi.useRealTimers();
    });

    it("writes them once, though the tool is put away or another picked meanwhile", async () => {
        stepRipple("counts", 1);
        await settle();
        const picked = pickByTap(
            { x: 0, y: 0 },
            { step: 10, reach: 10 },
            vi.fn(),
        );
        void writeRippleDraft();
        await vi.advanceTimersByTimeAsync(0);
        land();
        await picked;
        expect(rippleMoves).toHaveBeenCalledTimes(1);
        expect(useRippleStore.getState()).toMatchObject({
            draft: null,
            writing: null,
        });
    });

    it("drops a box pulled on a page the tool has left since", async () => {
        stepRipple("counts", 1);
        const pulled = finishRippleDrag(pull([1, 2, 3, 4]), 10, vi.fn());
        await vi.advanceTimersByTimeAsync(0);
        useTimelineSelectionStore.setState({
            selection: { kind: "range", start: 25, end: 41 },
        });
        setRippleTarget(onRipple(2, 25, [1, 2, 3, 4]));
        land();
        await pulled;
        expect(rippleMoves).toHaveBeenCalledTimes(1);
        expect(rippleMoves.mock.lastCall![0].box.start).toBe(9);
    });

    it("still knows the order inside each group after the counts are undone", async () => {
        const ONE_BY_ONE = onRipple(1, 9, [4, 3, 2, 1]);
        setRippleTarget(ONE_BY_ONE);
        stepRipple("together", 1);
        await settle();
        land();
        await vi.advanceTimersByTimeAsync(0);
        const byTwos = onWindows(
            1,
            9,
            rippleMoves.mock.lastCall![0].windows as Windows,
        );
        setRippleTarget(byTwos);
        stepRipple("counts", 1);
        await settle();
        land();
        await vi.advanceTimersByTimeAsync(0);
        // Undone: by twos, four counts each again
        setRippleTarget(byTwos);
        expect(canStepRipple("together", -1)).toBe(true);
        stepRipple("together", -1);
        await settle();
        expect(written()).toEqual({
            4: [1, 5],
            3: [2, 6],
            2: [3, 7],
            1: [4, 8],
        });
    });
});

describe("the counts of those picked", () => {
    const LINE = rippleWindows([[1], [2], [3], [4]], {
        start: 9,
        gap: 1,
        counts: 4,
    });

    beforeEach(() => {
        vi.useFakeTimers();
        rippleMoves.mockReset().mockResolvedValue({
            timelineId: 1,
            marcherIds: [1],
            ripple: { start: 9, end: 17, windows: new Map() },
        });
        openRipple();
    });
    afterEach(() => {
        dropRippleDraft();
        closeRipple();
        vi.useRealTimers();
    });

    it("brings them together at the first press, then moves them as one, and leaves the rest", async () => {
        setRippleTarget(onWindows(1, 9, LINE, [2, 3]));
        expect(shownCounts()).toBeNull();
        expect(shownPicked()).toEqual({ count: 2, leave: null, arrive: null });
        stepPicked("leave", 1);
        expect(shownPicked()).toMatchObject({ leave: 2, arrive: 6 });
        stepPicked("leave", 1);
        stepPicked("arrive", 1);
        expect(shownPicked()).toMatchObject({ leave: 3, arrive: 8 });
        await settle();
        expect(rippleMoves).toHaveBeenCalledTimes(1);
        expect(written()).toEqual({
            1: [1, 5],
            2: [3, 8],
            3: [3, 8],
            4: [4, 8],
        });
    });

    it("brings them together though one of them happens to arrive on the flag", () => {
        const late = rippleWindows([[1], [2]], {
            start: 20,
            gap: 1,
            counts: 4,
        });
        setRippleTarget(onWindows(1, 9, late, [1, 2]));
        setRipplePicked([1, 2]);
        stepPicked("leave", 1);
        expect(shownPicked()).toMatchObject({ leave: 12, arrive: 16 });
    });

    it("lets everyone arrive together though they leave one by one", async () => {
        setRippleTarget(onWindows(1, 9, LINE, [1, 2, 3, 4]));
        setRipplePicked([1, 2, 3, 4]);
        stepPicked("arrive", 1);
        await settle();
        expect(written()).toEqual({
            1: [1, 8],
            2: [2, 8],
            3: [3, 8],
            4: [4, 8],
        });
    });

    it("lets some who ripple in nothing yet leave late and still arrive with the page, in the page's ripple", async () => {
        setRippleTarget(onWindows(1, 9, LINE, [7, 8]));
        expect(shownPicked()).toMatchObject({ leave: 1, arrive: 17 });
        stepPicked("leave", 1);
        stepPicked("leave", 1);
        await settle();
        expect(written()).toEqual({
            1: [1, 5],
            2: [2, 6],
            3: [3, 7],
            4: [4, 8],
            7: [3, 17],
            8: [3, 17],
        });
    });

    it("keeps at least a count to move, and starts no sooner than the show", () => {
        setRippleTarget(
            onWindows(1, 1, new Map([[1, { start: 1, end: 2 }]]), [1]),
        );
        setRipplePicked([1]);
        expect(canStepPicked("leave", -1)).toBe(false);
        expect(canStepPicked("arrive", -1)).toBe(false);
        expect(canStepPicked("leave", 1)).toBe(true);
    });

    it("is about whoever is tapped, and on empty field about everyone again", async () => {
        const select = vi.fn();
        setRippleTarget(onWindows(1, 9, LINE));
        await pickByTap({ x: 42, y: 3 }, { step: 10, reach: 10 }, select);
        expect(select).toHaveBeenLastCalledWith([2]);
        setRippleTarget(onWindows(1, 9, LINE, [2]));
        await pickByTap({ x: 60, y: 90 }, { step: 10, reach: 10 }, select);
        expect(select).toHaveBeenLastCalledWith([1, 2, 3, 4]);
    });

    it("writes one group's counts before the next group is picked", async () => {
        const select = vi.fn();
        setRippleTarget(onWindows(1, 9, LINE, [1]));
        stepPicked("leave", 1);
        await finishRippleDrag(
            {
                kind: "loop",
                points: [
                    { x: 60, y: -20 },
                    { x: 140, y: -20 },
                    { x: 140, y: 20 },
                    { x: 60, y: 20 },
                    { x: 60, y: -16 },
                ],
            },
            10,
            select,
        );
        expect(written()).toMatchObject({ 1: [2, 6] });
        expect(rippleMoves).toHaveBeenCalledTimes(1);
        expect(select).toHaveBeenLastCalledWith([3, 4]);
    });

    it("goes back to nobody when nothing ripples", async () => {
        const select = vi.fn();
        setRippleTarget(onWindows(1, 9, new Map(), [2]));
        await pickEveryone(select);
        expect(select).toHaveBeenLastCalledWith([]);
    });
});
