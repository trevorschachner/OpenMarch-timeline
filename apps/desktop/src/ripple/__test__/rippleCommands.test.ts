import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    closeRipple,
    openRipple,
    readingRipple,
    setRipplePicked,
    setRippleTarget,
    setRippleWay,
    useRippleStore,
    type RipplePull,
    type RippleTarget,
} from "../rippleStore";
import { boxRound, RING_SIDE, sweepFrom, sweepOf } from "../rippleBox";
import {
    canGoAtOnce,
    canGoEachLine,
    canGoFromBothEnds,
    canGoInWaves,
    canRepeatRipple,
    canTurnLine,
    canReverseRipple,
    canStepPicked,
    canStepRipple,
    dropRippleDraft,
    dragMeeting,
    finishRipple,
    finishRippleDrag,
    goesFromBothEnds,
    goesInWaves,
    moveMeeting,
    pickByTap,
    pickEveryone,
    removeShownRipple,
    repeatRipple,
    reverseRipple,
    RIPPLE_DRAFT_MS,
    rippleByThread,
    rippleInOrder,
    shownAtOnce,
    shownCounts,
    shownLines,
    shownMeeting,
    shownPicked,
    shownSuggestion,
    shownThread,
    shuffleRipple,
    staysWholeRipple,
    stepPicked,
    stepRipple,
    toggleAtOnce,
    toggleBothEnds,
    toggleEachLine,
    toggleWaves,
    turnLine,
    typeRipple,
    writeRippleDraft,
} from "../rippleCommands";
import { linesOf } from "../eachLine";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { groupsOf, readRipple, rippleWindows } from "@/timeline/moveRipple";
import type { RippleWindow } from "@/timeline/moveRipple";

const { rippleMoves, readRippleCandidates } = vi.hoisted(() => ({
    rippleMoves: vi.fn(),
    readRippleCandidates: vi.fn(),
}));
vi.mock("@/db-functions/moveRipple", () => ({
    rippleMoves,
    readRippleCandidates,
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
        along: null,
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

    it("still shows them once written, before the tool has read the show again", async () => {
        stepRipple("counts", 1);
        await vi.advanceTimersByTimeAsync(RIPPLE_DRAFT_MS);
        expect(useRippleStore.getState().draft).toBeNull();
        expect(shownCounts()).toMatchObject({ gap: 1, counts: 5, inAll: 6 });
        // The next press goes on from there
        stepRipple("counts", 1);
        expect(shownCounts()).toMatchObject({ counts: 6 });
    });

    it("shows the counts before again when they're refused", async () => {
        rippleMoves.mockRejectedValue(new Error("no"));
        stepRipple("counts", 1);
        await vi.advanceTimersByTimeAsync(RIPPLE_DRAFT_MS);
        expect(shownCounts()).toMatchObject({ gap: 1, counts: 4 });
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

    it("runs as long as the counts apart need, on the ands too", async () => {
        setRippleTarget(onRipple(1, 9, [1, 2, 3, 4]));
        expect(shownCounts()).toMatchObject({ inAll: 7, workedOut: "inAll" });
        stepRipple("gap", -1);
        expect(shownCounts()).toMatchObject({ gap: 0.5, inAll: 5.5 });
        await settle();
        expect(written()).toEqual({
            1: [1, 5],
            2: [1.5, 5.5],
            3: [2, 6],
            4: [2.5, 6.5],
        });
        setRippleTarget(onWindows(1, 9, rippleMoves.mock.lastCall![0].windows));
        stepRipple("gap", 1);
        stepRipple("gap", 1);
        expect(shownCounts()).toMatchObject({ gap: 2, inAll: 10 });
    });

    it("gets everyone there by the counts in all, whatever else changes, until counts apart are set", async () => {
        setRippleTarget(onRipple(1, 9, [1, 2, 3, 4, 5]));
        typeRipple("inAll", 6);
        expect(shownCounts()).toMatchObject({
            gap: 0.5,
            counts: 4,
            inAll: 6,
            workedOut: "gap",
        });
        await settle();
        expect(written()[5]).toEqual([3, 7]);
        // Half a count apart in the show, and still 6 in all while the tool is on
        setRippleTarget(onWindows(1, 9, rippleMoves.mock.lastCall![0].windows));
        stepRipple("counts", 1);
        expect(shownCounts()).toMatchObject({ gap: 0.25, counts: 5, inAll: 6 });
        // Any longer and they'd all go at once
        expect(canStepRipple("counts", 1)).toBe(false);
        stepRipple("counts", -1);
        stepRipple("together", 1);
        expect(shownCounts()).toMatchObject({ together: 2, gap: 1, inAll: 6 });
        stepRipple("gap", 1);
        expect(shownCounts()).toMatchObject({
            gap: 2,
            inAll: 8,
            workedOut: "inAll",
        });
    });

    it("reads a quick ripple back as one that is there by its counts in all", async () => {
        const quick = rippleWindows(
            [1, 2, 3, 4, 5, 6, 7].map((id) => [id]),
            { start: 9, gap: 4 / 6, counts: 4 },
        );
        setRippleTarget(onWindows(1, 9, quick));
        expect(shownCounts()).toMatchObject({ inAll: 8, workedOut: "gap" });
        stepRipple("together", 1);
        expect(shownCounts()).toMatchObject({ together: 2, inAll: 8 });
        stepRipple("inAll", -1);
        expect(shownCounts()).toMatchObject({ gap: 1, inAll: 7 });
    });

    it("turns a quick ripple round, still a quick one", async () => {
        const order = [1, 2, 3, 4, 5, 6, 7].map((id) => [id]);
        const timing = { start: 9, gap: 4 / 6, counts: 4 };
        setRippleTarget(onWindows(1, 9, rippleWindows(order, timing)));
        reverseRipple();
        expect(shownCounts()).toMatchObject({ inAll: 8, workedOut: "gap" });
        await settle();
        expect(rippleMoves.mock.lastCall![0].windows).toEqual(
            rippleWindows([...order].reverse(), timing),
        );
    });

    it("brings a number typed to one it can be", () => {
        setRippleTarget(onRipple(1, 9, [1, 2, 3]));
        const typed = (which: Parameters<typeof typeRipple>[0], n: number) => {
            typeRipple(which, n);
            return shownCounts()![which];
        };
        expect(typed("gap", 1.4)).toBe(1.5);
        expect(typed("gap", 99)).toBe(16);
        expect(typed("together", 9)).toBe(3);
        expect(typed("together", 0)).toBe(1);
        expect(typed("inAll", 2)).toBe(5);
        expect(typed("counts", 9)).toBe(4);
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
        expect(shownCounts()).toMatchObject({ together: 2, gap: 2, counts: 4 });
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

describe("from both ends", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        rippleMoves.mockReset().mockResolvedValue({
            timelineId: 1,
            marcherIds: [1],
            ripple: { start: 9, end: 17, windows: new Map() },
        });
        openRipple();
        setRippleTarget(onRipple(1, 9, [1, 2, 3, 4, 5, 6, 7]));
    });
    afterEach(() => {
        dropRippleDraft();
        closeRipple();
        vi.useRealTimers();
    });

    /** The count each of those written last leaves on, by performer */
    const leaves = () => Object.values(written()).map(([leave]) => leave);
    /** Written, and the show read again */
    const landed = async () => {
        await settle();
        const { windows } = rippleMoves.mock.lastCall![0];
        const along = useRippleStore.getState().target?.along ?? null;
        setRippleTarget({ ...onWindows(1, 9, windows), along });
    };
    /** The show read again as written, with the line they stand in known, by a tool just opened */
    const reopened = async (along: number[][] | null) => {
        await settle();
        const { windows } = rippleMoves.mock.lastCall![0];
        closeRipple();
        openRipple();
        setRippleTarget({ ...onWindows(1, 9, windows), along });
    };
    const LINE = [1, 2, 3, 4, 5, 6, 7].map((id) => [id]);
    /** Has the last end leave `wait` groups after the first */
    const meetAt = (wait: number) =>
        moveMeeting(shownMeeting()!.spots.find((s) => s.wait === wait)!);

    it("sends both at once to meet in the middle, and one end again", async () => {
        toggleBothEnds();
        expect(goesFromBothEnds()).toBe(true);
        expect(shownCounts()).toMatchObject({ together: 1, gap: 1, inAll: 7 });
        await landed();
        expect(leaves()).toEqual([1, 2, 3, 4, 3, 2, 1]);
        toggleBothEnds();
        await landed();
        expect(leaves()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    });

    it("has one end wait for the other as the place they meet is moved", async () => {
        toggleBothEnds();
        meetAt(2);
        await landed();
        expect(leaves()).toEqual([1, 2, 3, 4, 5, 4, 3]);
        meetAt(-2);
        await landed();
        expect(leaves()).toEqual([3, 4, 5, 4, 3, 2, 1]);
    });

    it("writes the place dragged only once it's let go", async () => {
        toggleBothEnds();
        await landed();
        rippleMoves.mockClear();
        for (const wait of [1, 2, 3])
            dragMeeting(shownMeeting()!.spots.find((s) => s.wait === wait)!);
        await vi.advanceTimersByTimeAsync(5 * RIPPLE_DRAFT_MS);
        expect(rippleMoves).not.toHaveBeenCalled();
        await writeRippleDraft();
        expect(rippleMoves).toHaveBeenCalledTimes(1);
        expect(leaves()).toEqual([1, 2, 3, 4, 5, 5, 4]);
    });

    it("keeps a number typed while the show is read again, though the tool is put away first", async () => {
        const target = useRippleStore.getState().target;
        readingRipple(false);
        typeRipple("gap", 3);
        finishRipple();
        expect(useRippleStore.getState().on).toBe(true);
        setRippleTarget(target);
        await vi.advanceTimersByTimeAsync(0);
        expect(useRippleStore.getState().on).toBe(false);
        expect(leaves()).toEqual([1, 4, 7, 10, 13, 16, 19]);
    });

    it("goes at once when another page, or Home, is gone to while a number waits", () => {
        const { selection } = useTimelineSelectionStore.getState();
        useTimelineSelectionStore.setState({
            selection: { kind: "range", start: 9, end: 25 },
        });
        readingRipple(false);
        typeRipple("gap", 3);
        useTimelineSelectionStore.setState({ selection: { kind: "home" } });
        finishRipple();
        expect(useRippleStore.getState().on).toBe(false);
        useTimelineSelectionStore.setState({ selection });
    });

    it("forgets a number that waits once the ripple is removed", async () => {
        const target = useRippleStore.getState().target;
        readingRipple(false);
        typeRipple("gap", 3);
        await removeShownRipple();
        setRippleTarget(target);
        await settle();
        expect(rippleMoves).not.toHaveBeenCalled();
    });

    it("goes at once when it's put away again while it waits", async () => {
        readingRipple(false);
        typeRipple("gap", 3);
        finishRipple();
        finishRipple();
        expect(useRippleStore.getState().on).toBe(false);
        await vi.advanceTimersByTimeAsync(0);
        expect(rippleMoves).not.toHaveBeenCalled();
    });

    it("keeps everyone there by the counts in all", async () => {
        typeRipple("inAll", 7);
        toggleBothEnds();
        expect(shownCounts()).toMatchObject({ gap: 1, inAll: 7 });
        meetAt(2);
        expect(shownCounts()).toMatchObject({ gap: 0.75, inAll: 7 });
        toggleBothEnds();
        expect(shownCounts()).toMatchObject({ gap: 0.5, inAll: 7 });
    });

    it("goes from both by twos, and meets as near the same place", async () => {
        toggleBothEnds();
        stepRipple("together", 1);
        expect(shownCounts()).toMatchObject({ together: 2 });
        await landed();
        expect(leaves()).toEqual([1, 1, 2, 2, 2, 2, 1]);
        stepRipple("together", -1);
        await landed();
        expect(leaves()).toEqual([1, 2, 3, 4, 3, 2, 1]);
    });

    it("turned around goes from the middle out to both ends", async () => {
        toggleBothEnds();
        reverseRipple();
        await landed();
        expect(leaves()).toEqual([4, 3, 2, 1, 2, 3, 4]);
        expect(shownMeeting()?.outward).toBe(true);
        reverseRipple();
        await landed();
        expect(leaves()).toEqual([1, 2, 3, 4, 3, 2, 1]);
    });

    it("is about everyone still when an undo changes one end of it", () => {
        const { target } = useRippleStore.getState();
        expect(staysWholeRipple(new Set([5, 6, 7]))).toBe(true);
        expect(staysWholeRipple(new Set([7, 8]))).toBe(false);
        // Some picked for counts of their own: those the undo changed, as ever
        setRippleTarget({ ...target!, ids: [2, 3] });
        expect(staysWholeRipple(new Set([2]))).toBe(false);
    });

    it("is known again by the line they stand in", async () => {
        toggleBothEnds();
        meetAt(1);
        await reopened(null);
        expect(goesFromBothEnds()).toBe(false);
        await reopened(LINE);
        expect(goesFromBothEnds()).toBe(true);
        expect(shownCounts()).toMatchObject({ together: 1, gap: 1 });
        toggleBothEnds();
        await landed();
        expect(leaves()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    });

    it("is known again by twos too", async () => {
        toggleBothEnds();
        stepRipple("together", 1);
        await reopened(LINE);
        expect(goesFromBothEnds()).toBe(true);
        expect(shownCounts()).toMatchObject({ together: 2 });
    });

    it("shuffled goes from no end, and finds the ends of the line again", async () => {
        setRippleTarget({
            ...onRipple(1, 9, [1, 2, 3, 4, 5, 6, 7]),
            along: LINE,
        });
        toggleBothEnds();
        shuffleRipple(() => 0);
        expect(goesFromBothEnds()).toBe(false);
        await landed();
        expect([...leaves()].sort()).toEqual([1, 1, 2, 2, 3, 3, 4]);
        toggleBothEnds();
        expect(goesFromBothEnds()).toBe(true);
        const { spots } = shownMeeting()!;
        const x = spots.map((s) => s.at.x);
        expect(x).toEqual([...x].sort((a, b) => a - b));
    });

    it("needs three groups, with some time between them", () => {
        expect(canGoFromBothEnds()).toBe(true);
        typeRipple("gap", 0);
        expect(canGoFromBothEnds()).toBe(false);
        dropRippleDraft();
        setRippleTarget(onRipple(1, 9, [1, 2]));
        expect(canGoFromBothEnds()).toBe(false);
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

    const order = () => rippleMoves.mock.lastCall![0].order;

    it("goes in the order drawn through some, and only them when nobody was selected", async () => {
        setRippleWay("order");
        await rippleByThread([5, 2, 7], select);
        expect(order()).toEqual([[5], [2], [7]]);
        expect(select).toHaveBeenLastCalledWith([5, 2, 7]);
        await asWritten([5, 2, 7]);
        expect(shownThread()).toEqual({ order: [5, 2, 7], suggested: false });
        expect(shownCounts()).toMatchObject({ together: 1, gap: 1, counts: 4 });
        rippleMoves.mockClear();
        await rippleByThread([3], select);
        expect(rippleMoves).not.toHaveBeenCalled();
    });

    it("sends those selected it wasn't drawn through after them, in the order suggested", async () => {
        const target = onWindows(1, 9, new Map(), [1, 2, 3, 4, 5]);
        setRippleTarget({ ...target, suggested: [[5], [4], [3], [2], [1]] });
        await rippleByThread([2, 3], select);
        expect(order()).toEqual([[2], [3], [5], [4], [1]]);
    });

    it("starts a ripple over with those it goes through, as Set order does, as many at a time", async () => {
        const ids = [1, 2, 3, 4, 5, 6];
        await finishRippleDrag(pull(ids), 10, select);
        await asWritten(ids);
        stepRipple("together", 1);
        await vi.advanceTimersByTimeAsync(RIPPLE_DRAFT_MS);
        await asWritten(ids);
        await rippleByThread([3, 6, 5], select);
        expect(order()).toEqual([
            [3, 6],
            [5, 1],
            [2, 4],
        ]);
        await asWritten(ids);
        expect(shownCounts()).toMatchObject({ together: 2 });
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
        await rippleByThread(ids, select);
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

    it("still goes from both ends when a side is pulled again", async () => {
        const all = [1, 2, 3, 4, 5];
        await finishRippleDrag(pull(all), 10, select);
        await asWritten();
        toggleBothEnds();
        await settle();
        await asWritten();
        await finishRippleDrag(pull(all), 10, select);
        expect(rippleMoves.mock.lastCall![0].order).toEqual([
            [1, 5],
            [2, 4],
            [3],
        ]);
    });

    describe("out from a point", () => {
        /** A ring dropped on performer `on` of the line, over all eight */
        const ring = (on: number): RipplePull => {
            const { at } = onWindows(1, 9, new Map());
            const shape = {
                box: boxRound([...at.values()], 0)!,
                at,
                center: at.get(on)!,
            };
            return {
                kind: "pull",
                shape,
                side: RING_SIDE,
                sweep: sweepOf(shape, RING_SIDE),
                across: 50,
                hits: new Map([[on, 0]]),
                countMs: 500,
            };
        };
        const OUT = [[3], [2, 4], [1, 5], [6], [7], [8]];
        const order = () =>
            rippleMoves.mock.lastCall![0].order.map((ids: number[]) =>
                [...ids].sort((a, b) => a - b),
            );

        it("sends them off as far as they are from it, and has no ends to go from", async () => {
            await finishRippleDrag(ring(3), 10, select);
            expect(order()).toEqual(OUT);
            await asWritten();
            expect(canGoFromBothEnds()).toBe(false);
            expect(canReverseRipple()).toBe(true);
            reverseRipple();
            await settle();
            expect(written()).toMatchObject({ 8: [1, 5], 3: [6, 10] });
        });

        it("goes as whole rings though it went by threes or from both ends before", async () => {
            const all = [1, 2, 3, 4, 5, 6, 7, 8];
            await finishRippleDrag(pull(all), 10, select);
            await asWritten();
            stepRipple("together", 1);
            toggleBothEnds();
            await settle();
            await asWritten();
            await finishRippleDrag(ring(3), 10, select);
            expect(order()).toEqual(OUT);
        });

        it("shuffled is an order like any other, which can go from both ends", async () => {
            await finishRippleDrag(ring(3), 10, select);
            await asWritten();
            shuffleRipple();
            await settle();
            await asWritten();
            expect(canGoFromBothEnds()).toBe(true);
        });
    });

    it("keeps counts that differ as counts each change, and evens them out as counts apart do", async () => {
        const uneven = new Map(
            [9, 9, 13, 14].map((start, i) => [
                i + 1,
                { start, end: start + 4 },
            ]),
        );
        setRippleTarget(onWindows(1, 9, uneven));
        expect(shownCounts()).toMatchObject({
            together: null,
            gap: null,
            counts: 4,
        });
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
        stepRipple("gap", 1);
        expect(shownCounts()).toMatchObject({ gap: 2, counts: 5 });
    });
});

describe("several lines at once", () => {
    /** Two lines across, 1 to 5 and then, well to the right, 6 to 8, on one level */
    const AT = new Map(
        [0, 40, 80, 120, 160, 400, 440, 480].map((x, i) => [
            i + 1,
            { x, y: 0 },
        ]),
    );
    const on = (windows: Windows): RippleTarget => ({
        ...onWindows(1, 9, windows),
        at: AT,
        lines: linesOf(AT),
    });
    const select = vi.fn();
    const pullFrom = (side: "left" | "right") => {
        const box = boxRound([...AT.values()], 20)!;
        const sweep = sweepFrom(box, side);
        return finishRippleDrag(
            {
                kind: "pull",
                shape: { box, at: AT },
                side,
                sweep,
                across: sweep.length,
                hits: new Map([[1, 0]]),
                countMs: 500,
            },
            10,
            select,
        );
    };
    /** The tool reads what was written last */
    const read = async () => {
        await settle();
        const { ripple } = await rippleMoves.mock.results.at(-1)!.value;
        setRippleTarget(on(ripple.windows));
    };
    /** The count each of the eight leaves on */
    const leaves = () => {
        const { windows } = useRippleStore.getState().target!.ripple!;
        return AT.size === windows.size
            ? [...AT.keys()].map((id) => windows.get(id)!.start - 8).join("")
            : null;
    };
    const press = async (step: () => void) => {
        step();
        await read();
        return leaves();
    };

    beforeEach(() => {
        vi.useFakeTimers();
        rippleMoves
            .mockReset()
            .mockImplementation(
                async (args: {
                    order?: readonly (readonly number[])[];
                    timing?: { start: number; gap: number; counts: number };
                    windows?: Windows;
                }) => {
                    const windows =
                        args.windows ??
                        rippleWindows(args.order!, args.timing!);
                    return {
                        timelineId: 1,
                        marcherIds: [...windows.keys()],
                        ripple: readRipple(
                            [...windows].map(([marcherId, w]) => ({
                                marcherId,
                                ...w,
                            })),
                        )!,
                    };
                },
            );
        useTimelineSelectionStore.setState({
            selection: { kind: "range", start: 9, end: 25 },
        });
        setRippleWay("box");
        openRipple();
        setRippleTarget(on(new Map()));
    });
    afterEach(() => {
        dropRippleDraft();
        closeRipple();
        vi.useRealTimers();
    });

    /** The tool put away and opened again: only the counts tell it */
    const reopen = () => {
        const { target } = useRippleStore.getState();
        closeRipple();
        openRipple();
        setRippleTarget(target);
    };

    it("has each go from its own first, or one line after the other again", async () => {
        await pullFrom("left");
        await read();
        expect(leaves()).toBe("12345678");
        expect(shownLines()).toBeNull();
        expect(await press(toggleEachLine)).toBe("12345123");
        expect(shownLines()).toHaveLength(2);
        expect(shownCounts()).toMatchObject({ together: 1, gap: 1, inAll: 8 });
        expect(await press(toggleEachLine)).toBe("12345678");
    });

    it("turns one of them round, or all, and is still so when opened again", async () => {
        await pullFrom("left");
        await read();
        await press(toggleEachLine);
        expect(await press(() => turnLine(1))).toBe("12345321");
        reopen();
        expect(shownLines()).toHaveLength(2);
        expect(await press(reverseRipple)).toBe("54321123");
        expect(await press(() => turnLine(0))).toBe("12345123");
        reopen();
        expect(await press(toggleEachLine)).toBe("12345678");
    });

    it("goes by twos, from both ends, and to a number of counts in all, in every line", async () => {
        await pullFrom("left");
        await read();
        await press(toggleEachLine);
        expect(await press(() => stepRipple("together", 1))).toBe("11223112");
        expect(shownCounts()).toMatchObject({ together: 2 });
        reopen();
        expect(shownCounts()).toMatchObject({ together: 2 });
        // No more at a time than the longest line has
        typeRipple("together", 30);
        expect(shownCounts()).toMatchObject({ together: 5 });
        expect(await press(() => stepRipple("together", -1))).toBe("11112111");
        expect(await press(() => typeRipple("together", 1))).toBe("12345123");

        expect(await press(toggleBothEnds)).toBe("12321121");
        expect(canTurnLine()).toBe(false);
        expect(shownMeeting()).toBeNull();
        reopen();
        expect(goesFromBothEnds()).toBe(true);
        expect(await press(reverseRipple)).toBe("32123212");
        expect(await press(toggleBothEnds)).toMatch(/^(12345|54321)(123|321)$/);
        expect(await press(() => typeRipple("inAll", 6))).toMatch(/^1/);
        const { end } = useRippleStore.getState().target!.ripple!;
        expect(end).toBe(15);
    });

    it("keeps going at once when a side is pulled again, the way that side goes", async () => {
        await pullFrom("left");
        await read();
        await press(toggleEachLine);
        await pullFrom("right");
        await read();
        expect(leaves()).toBe("54321321");
    });

    it("isn't there in one line, or where they all leave together", async () => {
        await pullFrom("left");
        await read();
        expect(canGoEachLine()).toBe(true);
        typeRipple("gap", 0);
        expect(canGoEachLine()).toBe(false);
        dropRippleDraft();
        setRippleTarget({
            ...useRippleStore.getState().target!,
            lines: null,
        });
        expect(canGoEachLine()).toBe(false);
    });

    it("shuffled, goes in no line", async () => {
        await pullFrom("left");
        await read();
        await press(toggleEachLine);
        await press(() => shuffleRipple(() => 0.3));
        expect(shownLines()).toBeNull();
    });
});

describe("leaving or arriving together", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        rippleMoves.mockReset().mockResolvedValue({
            timelineId: 1,
            marcherIds: [1],
            ripple: { start: 9, end: 17, windows: new Map() },
        });
        openRipple();
        setRippleTarget(onRipple(1, 9, [1, 2, 3, 4]));
    });
    afterEach(() => {
        dropRippleDraft();
        closeRipple();
        vi.useRealTimers();
    });

    /** Written, and the show read again by a tool just opened */
    const reopened = async () => {
        await settle();
        const { windows } = rippleMoves.mock.lastCall![0];
        closeRipple();
        openRipple();
        setRippleTarget(onWindows(1, 9, windows));
    };

    it("has them leave in turn and all arrive with the last, in as many counts in all", async () => {
        toggleAtOnce("arrive");
        expect(shownAtOnce()).toBe("arrive");
        expect(shownCounts()).toMatchObject({ gap: 1, counts: 4, inAll: 7 });
        await reopened();
        expect(written()).toEqual({
            1: [1, 8],
            2: [2, 8],
            3: [3, 8],
            4: [4, 8],
        });
        expect(shownAtOnce()).toBe("arrive");
        expect(shownCounts()).toMatchObject({ gap: 1, counts: 4, inAll: 7 });
    });

    it("has them leave together and arrive in turn, then both in turn again", async () => {
        toggleAtOnce("arrive");
        toggleAtOnce("leave");
        await reopened();
        expect(written()).toEqual({
            1: [1, 5],
            2: [1, 6],
            3: [1, 7],
            4: [1, 8],
        });
        toggleAtOnce("leave");
        expect(shownAtOnce()).toBeNull();
        await reopened();
        expect(written()).toEqual({
            1: [1, 5],
            2: [2, 6],
            3: [3, 7],
            4: [4, 8],
        });
    });

    it.each(["leave", "arrive"] as const)(
        "keeps all to %s together as its numbers change and it's turned around",
        async (which) => {
            toggleAtOnce(which);
            await reopened();
            stepRipple("counts", 1);
            await reopened();
            stepRipple("together", 1);
            await reopened();
            typeRipple("inAll", 9);
            await reopened();
            reverseRipple();
            await reopened();
            expect(shownAtOnce()).toBe(which);
            expect(shownCounts()).toMatchObject({
                together: 2,
                counts: 5,
                inAll: 9,
            });
            const at = written();
            expect(at).toEqual(
                which === "leave"
                    ? { 1: [1, 10], 2: [1, 10], 3: [1, 6], 4: [1, 6] }
                    : { 1: [5, 10], 2: [5, 10], 3: [1, 10], 4: [1, 10] },
            );
        },
    );

    it("goes on when they're drawn in another order", async () => {
        toggleAtOnce("arrive");
        await reopened();
        await rippleByThread([4, 3, 2, 1], vi.fn());
        expect(rippleMoves.mock.lastCall![0]).toMatchObject({
            order: [[4], [3], [2], [1]],
            timing: { start: 9, gap: 1, counts: 4, atOnce: "arrive" },
        });
    });

    it("isn't there for a ripple that goes all at once", () => {
        stepRipple("gap", -1);
        stepRipple("gap", -1);
        expect(shownCounts()!.gap).toBe(0);
        expect(canGoAtOnce()).toBe(false);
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

describe("in waves", () => {
    const eight = Array.from({ length: 8 }, (_, i) => [i + 1]);
    /** The line they stand in, which tells it when it's opened again */
    const read = (target: RippleTarget): RippleTarget => ({
        ...target,
        along: eight,
    });
    const leaves = () => {
        const w = written();
        return eight.map(([id]) => w[id!]![0]).join("");
    };
    const press = async (step: () => void) => {
        step();
        await settle();
        const { windows } = rippleMoves.mock.lastCall![0] as {
            windows: Windows;
        };
        setRippleTarget(read(onWindows(1, 9, windows)));
        return leaves();
    };
    const reopen = () => {
        const { target } = useRippleStore.getState();
        closeRipple();
        openRipple();
        setRippleTarget(target);
    };

    beforeEach(() => {
        vi.useFakeTimers();
        readRippleCandidates.mockReset();
        rippleMoves
            .mockReset()
            .mockImplementation(async ({ windows }: { windows: Windows }) => ({
                timelineId: 1,
                marcherIds: [...windows.keys()],
                ripple: readRipple(
                    [...windows].map(([marcherId, w]) => ({ marcherId, ...w })),
                )!,
            }));
        useTimelineSelectionStore.setState({
            selection: { kind: "range", start: 9, end: 25 },
        });
        openRipple();
        setRippleTarget(read(onRipple(1, 9, eight.flat())));
    });
    afterEach(() => {
        dropRippleDraft();
        closeRipple();
        vi.useRealTimers();
    });

    it("sends the second off as the first is halfway, by as many as each wave has", async () => {
        expect(shownCounts()!.every).toBeNull();
        expect(goesInWaves()).toBe(false);
        expect(await press(toggleWaves)).toBe("12341234");
        expect(shownCounts()).toMatchObject({
            every: 4,
            together: 1,
            inAll: 7,
        });
        expect(await press(() => stepRipple("every", -1))).toBe("12312312");
        expect(await press(() => stepRipple("every", -1))).toBe("12121212");
        expect(canStepRipple("every", -1)).toBe(false);
        expect(await press(() => typeRipple("every", 40))).toBe("12345671");
        expect(canStepRipple("every", 1)).toBe(false);
        expect(await press(toggleWaves)).toBe("12345678");
    });

    it("is still so when opened again, by twos too", async () => {
        await press(toggleWaves);
        reopen();
        expect(shownCounts()).toMatchObject({ every: 4, together: 1 });
        // As many in each wave
        expect(await press(() => stepRipple("together", 1))).toBe("11221122");
        expect(shownCounts()).toMatchObject({ every: 4, together: 2 });
        reopen();
        expect(shownCounts()).toMatchObject({ every: 4, together: 2 });
        expect(await press(toggleWaves)).toBe("11223344");
    });

    it("turns round, goes from both ends, and holds the counts in all", async () => {
        await press(toggleWaves);
        await press(() => stepRipple("every", -1));
        expect(await press(reverseRipple)).toBe("21321321");
        expect(await press(reverseRipple)).toBe("12312312");
        expect(await press(toggleBothEnds)).toBe("12311321");
        expect(await press(toggleBothEnds)).toBe("12312312");
        expect(await press(() => typeRipple("inAll", 8))).toBe("13513513");
    });

    it("says how many each wave has from both ends, and comes back to it", async () => {
        await press(toggleBothEnds);
        expect(await press(toggleWaves)).toBe("12122121");
        // Two from either end
        expect(shownCounts()).toMatchObject({ every: 4, together: 1 });
        await press(toggleBothEnds);
        await press(() => typeRipple("every", 4));
        for (const [by, every] of [
            [1, 4],
            [1, 6],
            [-1, 4],
            [-1, 4],
        ] as const) {
            await press(() => stepRipple("together", by));
            expect(shownCounts()!.every).toBe(every);
        }
    });

    it("shuffles into no waves, and needs three turns with time between", async () => {
        await press(toggleWaves);
        await press(() => shuffleRipple(() => 0.3));
        expect(goesInWaves()).toBe(false);
        typeRipple("gap", 0);
        expect(canGoInWaves()).toBe(false);
        dropRippleDraft();
        setRippleTarget(onRipple(1, 9, [1, 2]));
        expect(canGoInWaves()).toBe(false);
    });

    it("isn't read into a block that goes rank by rank", () => {
        // Files of two, one after another in the order suggested; ranks of four go as one
        const ranks = rippleWindows(
            [
                [1, 3, 5, 7],
                [2, 4, 6, 8],
            ],
            {
                start: 9,
                gap: 1,
                counts: 4,
            },
        );
        setRippleTarget({
            ...onWindows(1, 9, ranks),
            along: [
                [1, 2],
                [3, 4],
                [5, 6],
                [7, 8],
            ],
        });
        expect(shownCounts()).toMatchObject({ every: null, together: 4 });
    });

    describe("on the next page too", () => {
        const boxes = [
            { start: 9, end: 25 },
            { start: 25, end: 33 },
        ];
        beforeEach(() => {
            useTimelineSelectionStore.setState({
                pageBoxes: boxes as ReturnType<
                    typeof useTimelineSelectionStore.getState
                >["pageBoxes"],
            });
        });
        afterEach(() => useTimelineSelectionStore.setState({ pageBoxes: [] }));

        it("ripples those who move there with the same counts, and goes along", async () => {
            readRippleCandidates.mockResolvedValue(
                new Map([
                    [1, { blocked: null }],
                    [2, { blocked: "still" }],
                    [3, { blocked: null }],
                ]),
            );
            const select = vi.fn();
            expect(canRepeatRipple()).toBe(true);
            const done = repeatRipple(select);
            await vi.advanceTimersByTimeAsync(2_000);
            await done;
            expect(written(25)).toEqual({ 1: [1, 5], 3: [3, 7] });
            expect(rippleMoves.mock.lastCall![0].box).toEqual(boxes[1]);
            expect(useTimelineSelectionStore.getState().selection).toEqual({
                kind: "range",
                start: 25,
                end: 33,
            });
            expect(select).toHaveBeenLastCalledWith([1, 3]);
        });

        it("stays where it is when nobody moves there, or there is no next page", async () => {
            readRippleCandidates.mockResolvedValue(new Map());
            await repeatRipple(vi.fn());
            expect(rippleMoves).not.toHaveBeenCalled();
            expect(
                useTimelineSelectionStore.getState().selection,
            ).toMatchObject({ start: 9 });
            useTimelineSelectionStore.setState({
                pageBoxes: [boxes[0]!] as never,
            });
            expect(canRepeatRipple()).toBe(false);
        });
    });
});
