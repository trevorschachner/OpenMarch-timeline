import { describe, expect } from "vitest";
import { asc } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { getTestWithHistory } from "@/test/history";
import { createCues, editCues, getCues } from "@/db-functions/cues";
import { performRedo, performUndo } from "@/db-functions/history";
import { planPositionFix } from "../positionFix";

/** The show's beats in order, with what the compile reads of them */
const beatsOf = async (db: DbConnection) =>
    await db
        .select({
            id: schema.beats.id,
            position: schema.beats.position,
            duration: schema.beats.duration,
        })
        .from(schema.beats)
        .orderBy(asc(schema.beats.position))
        .all();

describeDbTests("fixing a marked Position cue", (it) => {
    const testWithHistory = getTestWithHistory(it, [
        schema.cues,
        schema.cue_marchers,
        schema.marchers,
        schema.beats,
    ]);

    describe("the write", () => {
        testWithHistory(
            "is one undo step: undo brings the cues back as they were, redo makes the fix again",
            async ({ db, marchersAndPages, expectNumberOfChanges }) => {
                const ids = marchersAndPages.expectedMarchers
                    .slice(0, 2)
                    .map((m) => m.id);
                const beats = await beatsOf(db);
                const timed = beats.filter((b) => b.duration > 0);
                // both toss, and the first throws again on the catch; the second is free
                await createCues({
                    db,
                    newCues: [
                        {
                            type: "position",
                            beatId: timed[2]!.id,
                            value: "builtin:rifle.toss",
                            settings: { turns: 2 },
                            length: 2,
                            marcherIds: [ids[0]!],
                            label: null,
                        },
                        {
                            type: "position",
                            beatId: timed[4]!.id,
                            value: "builtin:rifle.toss",
                            settings: { turns: 2 },
                            length: 2,
                            marcherIds: ids,
                            label: "Both",
                        },
                    ],
                });
                const before = await getCues({ db });
                const shared = before.find((c) => c.marcherIds.length === 2)!;
                const fix = planPositionFix({
                    // the compile reads only their section: rifles here
                    show: {
                        marchers: ids.map((id) => ({ id, section: "Rifle" })),
                        beats,
                        cues: before,
                    },
                    kind: "later",
                    targets: [{ cueId: shared.id, marcherIds: [ids[0]!] }],
                    labelFor: (who) => who.join(","),
                })!;
                expect(fix).not.toBeNull();
                await editCues({
                    db,
                    cueIds: new Set(fix.edit.deletedCueIds),
                    modifiedCues: fix.edit.modifiedCues,
                    newCues: fix.edit.newCues,
                });
                const after = await getCues({ db });
                expect(
                    after.map((c) => [c.beatId, c.marcherIds, c.length]),
                ).toEqual([
                    [timed[2]!.id, [ids[0]], 2],
                    [timed[4]!.id, [ids[1]], 2],
                    [timed[5]!.id, [ids[0]], 2],
                ]);

                await performUndo(db);
                expect(await getCues({ db })).toEqual(before);
                await performRedo(db);
                expect(
                    (await getCues({ db })).map((c) => [
                        c.beatId,
                        c.marcherIds,
                        c.length,
                    ]),
                ).toEqual(after.map((c) => [c.beatId, c.marcherIds, c.length]));
                await expectNumberOfChanges.test(db, 2);
            },
        );
    });
});
