import { afterEach, beforeAll, describe, expect, it } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { DbConnection, describeDbTests } from "@/test/base";
import { convertPagesToTimeline } from "@/test/convertPages";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import { readShowTiming } from "@/timeline/showTiming";
import { pageEndBeat } from "@/timeline/timelineCanvas";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { performUndo } from "../history";
import { setLocked } from "../lockedItems";
import {
    readRippleMove,
    rippleMoves,
    type RippleMoveArgs,
} from "../moveRipple";
import { spotTrades } from "../rippleTrades";
import {
    moveMarchersInTarget,
    type TimelineEditTarget,
} from "../timelineMoves";

beforeAll(async () => {
    await tolgee.run();
});

keepFixturesInPageMode("its tests convert the show themselves");

afterEach(() => stopTimelineResolver());

type Spot = readonly [number, number];
type Four = [number, number, number, number];

/**
 * Four performers in a line at the end of page 2, `a` first, who ripple down it on page 3 (or the
 * page `on`), each in three counts and a count apart
 */
const line = async (
    db: DbConnection,
    marchers: { expectedMarchers: readonly { id: number }[] },
    {
        on = 2,
        timing,
    }: { on?: number; timing?: (s: number) => RippleMoveArgs["timing"] } = {},
) => {
    await convertPagesToTimeline(db);
    await startTimelineResolver(db);
    const pages = [...(await readShowTiming(db)).pages].sort(
        (x, y) => x.order - y.order,
    );
    const box = (i: number) => ({
        start: pageEndBeat(pages[i - 1]!),
        end: pageEndBeat(pages[i]!),
    });
    const four = marchers.expectedMarchers
        .map((m) => m.id)
        .sort((x, y) => x - y)
        .slice(0, 4) as Four;
    const send = async (
        to: ReadonlyMap<number, Spot>,
        target: TimelineEditTarget = { kind: "range", ...box(1) },
    ) => {
        await moveMarchersInTarget({
            db,
            target,
            moves: [...to].map(([marcherId, [x, y]]) => ({ marcherId, x, y })),
        });
        await timelineResolverSettled();
    };
    const spot = (k: number): Spot => [100 + 20 * k, 200];
    await send(new Map(four.map((id, k) => [id, spot(k)])));
    // Back where the page starts takes its move away, so they stand still up to the ripple's page
    for (let i = 2; i < on; i += 1)
        await send(new Map(four.map((id, k) => [id, spot(k)])), {
            kind: "range",
            ...box(i),
        });
    await send(new Map(four.map((id, k) => [id, [100 + 20 * k, 400]])), {
        kind: "range",
        ...box(on),
    });
    const page = box(on);
    const { timelineId } = await rippleMoves({
        db,
        box: page,
        order: four.map((id) => [id]),
        timing: timing?.(page.start) ?? {
            start: page.start,
            gap: 1,
            counts: 3,
        },
    });
    await timelineResolverSettled();
    return {
        four,
        box,
        send,
        spot,
        order: async () =>
            (await readRippleMove(db, timelineId))!.order.map((s) => [...s]),
        at: (id: number, beat: number) =>
            useTimelineResolverStore
                .getState()
                .resolver!.positionAt(id, beat)
                .map((v) => Math.round(v * 1000) / 1000),
    };
};

describeDbTests("trading spots keeps the ripple's order (UI-29)", (it) => {
    it("two who swap take each other's counts, in one undo step", async ({
        db,
        marchersAndPages,
    }) => {
        const { four, send, spot, order, at, box } = await line(
            db,
            marchersAndPages,
        );
        const [a, b, c, d] = four;
        await send(
            new Map([
                [a, spot(2)],
                [c, spot(0)],
            ]),
        );
        expect(await order()).toEqual([[c], [b], [a], [d]]);
        // They still go where the page sends them
        expect(at(a, box(2).end)).toEqual([100, 400]);
        expect(at(c, box(2).end)).toEqual([140, 400]);
        expect((await performUndo(db)).success).toBe(true);
        await timelineResolverSettled();
        expect(await order()).toEqual([[a], [b], [c], [d]]);
        expect(at(a, box(1).end)).toEqual([100, 200]);
    });

    it("a whole line turned round still goes from the same side", async ({
        db,
        marchersAndPages,
    }) => {
        const { four, send, spot, order } = await line(db, marchersAndPages);
        const [a, b, c, d] = four;
        await send(new Map(four.map((id, k) => [id, spot(3 - k)])));
        expect(await order()).toEqual([[d], [c], [b], [a]]);
    });

    it("three who pass their spots along each take the counts of the spot they get", async ({
        db,
        marchersAndPages,
    }) => {
        const { four, send, spot, order } = await line(db, marchersAndPages);
        const [a, b, c, d] = four;
        await send(
            new Map([
                [a, spot(1)],
                [b, spot(2)],
                [c, spot(0)],
            ]),
        );
        expect(await order()).toEqual([[c], [a], [b], [d]]);
    });

    it("counts the swap on the page they stand still before the ripple", async ({
        db,
        marchersAndPages,
    }) => {
        // Nothing moves them between page 2 and the ripple on page 4
        const { four, send, spot, order } = await line(db, marchersAndPages, {
            on: 3,
        });
        const [a, b, c, d] = four;
        await send(
            new Map([
                [a, spot(1)],
                [b, spot(0)],
            ]),
        );
        expect(await order()).toEqual([[b], [a], [c], [d]]);
    });

    it("counts it at the starting spots too, for a ripple on the first page", async ({
        db,
        marchersAndPages,
    }) => {
        await convertPagesToTimeline(db);
        await startTimelineResolver(db);
        const [first, second] = [...(await readShowTiming(db)).pages].sort(
            (x, y) => x.order - y.order,
        );
        const box = { start: pageEndBeat(first!), end: pageEndBeat(second!) };
        const [a, b, c] = marchersAndPages.expectedMarchers.map((m) => m.id);
        const send = async (
            target: TimelineEditTarget,
            to: readonly (readonly [number, number, number])[],
        ) => {
            await moveMarchersInTarget({
                db,
                target,
                moves: to.map(([marcherId, x, y]) => ({ marcherId, x, y })),
            });
            await timelineResolverSettled();
        };
        const three = [a!, b!, c!];
        await send(
            { kind: "home" },
            three.map((id, k) => [id, 100 + 20 * k, 200]),
        );
        await send(
            { kind: "range", ...box },
            three.map((id, k) => [id, 100 + 20 * k, 400]),
        );
        const { timelineId } = await rippleMoves({
            db,
            box,
            order: three.map((id) => [id]),
        });
        await timelineResolverSettled();
        await send({ kind: "home" }, [
            [a!, 140, 200],
            [c!, 100, 200],
        ]);
        expect((await readRippleMove(db, timelineId))!.order).toEqual([
            [c],
            [b],
            [a],
        ]);
    });

    it("leaves the counts alone when the spots are new, or only one goes", async ({
        db,
        marchersAndPages,
    }) => {
        const { four, send, spot, order } = await line(db, marchersAndPages);
        const [a, b, c, d] = four;
        await send(
            new Map([
                [a, [300, 220]],
                [b, [320, 220]],
            ]),
        );
        expect(await order()).toEqual([[a], [b], [c], [d]]);
        // Into c's spot, with c sent somewhere new: no trade
        await send(
            new Map([
                [b, spot(2)],
                [c, [340, 220]],
            ]),
        );
        expect(await order()).toEqual([[a], [b], [c], [d]]);
    });

    it("leaves them alone when they trade where the ripple arrives", async ({
        db,
        marchersAndPages,
    }) => {
        const { four, send, order, box } = await line(db, marchersAndPages);
        const [a, b, c, d] = four;
        await send(
            new Map([
                [a, [120, 400]],
                [b, [100, 400]],
            ]),
            { kind: "range", ...box(2) },
        );
        expect(await order()).toEqual([[a], [b], [c], [d]]);
    });

    it("leaves them alone when one of the two is locked and stays", async ({
        db,
        marchersAndPages,
    }) => {
        const { four, send, spot, order } = await line(db, marchersAndPages);
        const [a, b, c, d] = four;
        await setLocked({ db, marcherIds: [b], locked: true });
        await send(
            new Map([
                [a, spot(1)],
                [b, spot(0)],
            ]),
        );
        expect(await order()).toEqual([[a], [b], [c], [d]]);
    });

    it("makes the swap even when the ripple can't follow", async ({
        db,
        marchersAndPages,
    }) => {
        const { four, send, spot, order, at, box } = await line(
            db,
            marchersAndPages,
        );
        const [a, b, c, d] = four;
        // a goes on page 3 to where b stood, so after the swap a stands still there
        await send(new Map([[a, spot(1)]]), { kind: "range", ...box(2) });
        await send(
            new Map([
                [a, spot(1)],
                [b, spot(0)],
            ]),
        );
        expect(at(a, box(1).end)).toEqual(spot(1));
        expect(at(b, box(1).end)).toEqual(spot(0));
        expect((await order()).flat().sort()).toEqual([a, b, c, d].sort());
    });
});

describe("spotTrades", () => {
    const at = (...spots: Spot[]) =>
        new Map(spots.map((s, id) => [id, [s[0], s[1]] as [number, number]]));
    const all = () => true;

    it("reads two who share a spot as one each", () => {
        // 0 and 1 stand on one spot and trade with 2 and 3, who share another
        expect([
            ...spotTrades(
                at([0, 0], [0, 0], [5, 5], [5, 5]),
                at([5, 5], [5, 5], [0, 0], [0, 0]),
                all,
            ),
        ]).toEqual([
            [0, 2],
            [2, 0],
            [1, 3],
            [3, 1],
        ]);
    });

    it("isn't one between two ripples", () => {
        expect(
            spotTrades(at([0, 0], [5, 5]), at([5, 5], [0, 0]), () => false)
                .size,
        ).toBe(0);
    });
});
