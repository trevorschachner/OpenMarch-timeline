import { afterEach, beforeAll, describe, expect, vi } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { describeDbTests, type DbConnection } from "@/test/base";
import { convertPagesToTimeline } from "@/test/convertPages";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import { readPageBoxes } from "@/db-functions/timelineMoveNames";
import { rippleMoves } from "@/db-functions/moveRipple";
import { moveMarchersInTarget } from "@/db-functions/timelineMoves";
import { setLocked } from "@/db-functions/lockedItems";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
} from "@/timeline/timelineStore";
import { readRippleTarget } from "../useRipple";

const held = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/global/database/db", async (original) => ({
    ...(await original<object>()),
    get db() {
        return held.db;
    },
}));

beforeAll(async () => {
    await tolgee.run();
});
keepFixturesInPageMode("its tests convert the show themselves");
afterEach(() => stopTimelineResolver());

describeDbTests("what the Ripple tool shows (UI-29)", (it) => {
    describe("with a locked performer in the ripple", () => {
        it("has them in its line and lines, so nothing made of those leaves them behind", async ({
            db,
            marchersAndPages,
        }) => {
            held.db = db as DbConnection;
            await convertPagesToTimeline(db);
            await startTimelineResolver(db);
            const box = (await readPageBoxes(db))[1]!;
            const all = marchersAndPages.expectedMarchers
                .map((m) => m.id)
                .sort((a, b) => a - b)
                .slice(0, 8);
            // Two lines of four, well apart
            const spot = (k: number) => ({
                x: 200 + (k % 4) * 24 + (k > 3 ? 400 : 0),
                y: 300,
            });
            for (const [start, y] of [
                [(await readPageBoxes(db))[0]!.start, 0],
                [box.start, 100],
            ] as const) {
                const end = start === box.start ? box.end : box.start;
                await moveMarchersInTarget({
                    db,
                    target: { kind: "range", start, end },
                    moves: all.map((marcherId, k) => ({
                        marcherId,
                        x: spot(k).x,
                        y: spot(k).y + y,
                    })),
                });
            }
            await rippleMoves({ db, box, order: all.map((id) => [id]) });
            const lockedId = all[2]!;
            await setLocked({ db, marcherIds: [lockedId], locked: true });
            await timelineResolverSettled();
            useTimelineSelectionStore.setState({
                pageBoxes: (await readPageBoxes(db)) as never,
                selection: { kind: "range", ...box },
                playheadBeat: box.end,
            });

            const target = (await readRippleTarget([]))!;

            expect(target.at.has(lockedId)).toBe(false);
            expect(target.along?.flat()).toHaveLength(8);
            expect(target.lines?.map((line) => line.length)).toEqual([4, 4]);
        });
    });
});
