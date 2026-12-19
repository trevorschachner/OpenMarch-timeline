import { describe, expect } from "vitest";
import { asc } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { getTestWithHistory } from "@/test/history";
import { createCues, editCues, getCues } from "@/db-functions/cues";
import { performRedo, performUndo } from "@/db-functions/history";
import { planRipple } from "../ripple";

/** The show's beat ids in order, without the fixed first beat */
const beatIds = async (db: DbConnection) =>
    (
        await db
            .select({ id: schema.beats.id })
            .from(schema.beats)
            .orderBy(asc(schema.beats.position))
            .all()
    )
        .map((b) => b.id)
        .slice(1);

describeDbTests("rippling a Position cue", (it) => {
    const testWithHistory = getTestWithHistory(it, [
        schema.cues,
        schema.cue_marchers,
        schema.marchers,
        schema.beats,
    ]);

    describe("the write", () => {
        testWithHistory(
            "replaces the cue with one per step as one undo step; undo brings the cue back",
            async ({ db, marchersAndPages, expectNumberOfChanges }) => {
                const ids = marchersAndPages.expectedMarchers
                    .slice(0, 3)
                    .map((m) => m.id);
                const beats = await beatIds(db);
                const [cue] = await createCues({
                    db,
                    newCues: [
                        {
                            type: "position",
                            beatId: beats[0]!,
                            value: "builtin:flag.toss",
                            settings: { turns: 1 },
                            length: 2,
                            marcherIds: ids,
                            label: "Flags",
                        },
                    ],
                });
                const before = await getCues({ db });
                const countOfBeat = new Map(beats.map((id, c) => [id, c]));
                const { edit } = planRipple({
                    cues: before,
                    source: [cue!],
                    steps: ids.map((id) => [id]),
                    gap: 1,
                    countOf: (id) => countOfBeat.get(id),
                    beatIds: beats,
                    labelFor: () => null,
                });
                await editCues({
                    db,
                    cueIds: new Set(edit!.deletedCueIds),
                    modifiedCues: edit!.modifiedCues,
                    newCues: edit!.newCues,
                });
                const after = await getCues({ db });
                expect(after.map((c) => [c.beatId, c.marcherIds])).toEqual(
                    ids.map((id, i) => [beats[i], [id]]),
                );
                expect(
                    after.every(
                        (c) =>
                            c.value === "builtin:flag.toss" &&
                            c.length === 2 &&
                            c.settings.turns === 1,
                    ),
                ).toBe(true);

                await performUndo(db);
                expect(await getCues({ db })).toEqual(before);
                await performRedo(db);
                expect(
                    (await getCues({ db })).map((c) => [
                        c.beatId,
                        c.marcherIds,
                    ]),
                ).toEqual(after.map((c) => [c.beatId, c.marcherIds]));
                await expectNumberOfChanges.test(db, 2);
            },
        );
    });
});
