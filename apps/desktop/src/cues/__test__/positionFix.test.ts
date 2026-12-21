// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { DatabaseCue } from "@/db-functions/cues";
import { compileShowCues } from "../showCues";
import { previewCueEdit } from "../equipment";
import { positionLane } from "../equipmentLane";
import {
    rushedCues,
    shortCues,
    tossNumberOf,
    unpreparedCues,
} from "../position";
import {
    markedPerformers,
    markedRippleSteps,
    planPositionFix,
    positionFixes,
    type FixShow,
    type PositionFix,
} from "../positionFix";

/** Three rifles (1, 2, 3) and a flag (4) over 32 counts at 120 bpm; counts 0–31 are beat ids 100–131 */
const MARCHERS = [
    ...[1, 2, 3].map((id) => ({ id, section: "Rifle" })),
    { id: 4, section: "Color Guard" },
];
const BEATS = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: 32 }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];
const beatOf = (count: number) => 100 + count;
const countOf = (beatId: number) => beatId - 100;

let nextId = 1;
const cue = (
    count: number,
    key: string,
    marcherIds: number[],
    extra: Partial<DatabaseCue> = {},
): DatabaseCue => ({
    id: nextId++,
    type: "position",
    beatId: beatOf(count),
    value: `builtin:${key}`,
    settings: {},
    length: null,
    transition: null,
    marcherIds,
    label: null,
    notes: null,
    createdAt: "",
    updatedAt: "",
    ...extra,
});
const toss = (count: number, turns: number, marcherIds = [1], length = 2) =>
    cue(count, "rifle.toss", marcherIds, { length, settings: { turns } });
const showOf = (cues: DatabaseCue[]): FixShow => ({
    marchers: MARCHERS,
    beats: BEATS,
    cues,
});
const compiledOf = (cues: readonly DatabaseCue[]) =>
    compileShowCues(MARCHERS, BEATS, cues).compiled;
const labelFor = () => null;

/** Every mark the lane draws for `marcherId`, by cue id and kind */
const marks = (cues: readonly DatabaseCue[], marcherId: number) => {
    const compiled = compiledOf(cues);
    return [
        ...[...unpreparedCues(compiled, marcherId).keys()].map(
            (id) => `${id}:notPlayed`,
        ),
        ...[...rushedCues(compiled, marcherId).keys()].map(
            (id) => `${id}:rushed`,
        ),
        ...[...shortCues(compiled, marcherId).keys()].map(
            (id) => `${id}:tooShort`,
        ),
    ];
};

/** The cue the fix leaves for `marcherId` on the target's value, after the write */
const fixedCueFor = (
    after: readonly DatabaseCue[],
    fix: PositionFix,
    marcherId: number,
    value: string,
) =>
    after.find(
        (c, i) =>
            c.value === value &&
            c.marcherIds.includes(marcherId) &&
            (c.id === fix.targets[0]!.cueId ||
                i >= after.length - fix.edit.newCues.length),
    );

/** The count a toss of `cues` is caught on, for `marcherId` */
const catchesOf = (cues: readonly DatabaseCue[], marcherId: number) =>
    cues
        .filter(
            (c) =>
                c.value === "builtin:rifle.toss" &&
                c.marcherIds.includes(marcherId),
        )
        .map((c) => countOf(c.beatId) + c.length!)
        .sort((a, b) => a - b);

describe("the planner marks a toss thrown with no time to prepare", () => {
    it("a drop spin straight into a toss on its last click, and a toss on the last one's catch", () => {
        const spin = cue(8, "rifle.dropSpin", [1], { length: 2 });
        const after = toss(10, 4);
        expect([...rushedCues(compiledOf([spin, after]), 1)]).toEqual([
            [after.id, 1],
        ]);
        const first = toss(8, 2);
        const second = toss(10, 2);
        expect([...rushedCues(compiledOf([first, second]), 1)]).toEqual([
            [second.id, 1],
        ]);
        // a count of prep is enough: no mark
        expect(rushedCues(compiledOf([first, toss(11, 2)]), 1).size).toBe(0);
        // a parallel toss has its own least prep: it is not played, and never also rushed
        const parallel = cue(10, "rifle.parallelToss", [1], {
            length: 1,
            settings: { turns: 1 },
        });
        const compiled = compiledOf([first, parallel]);
        expect(unpreparedCues(compiled, 1).has(parallel.id)).toBe(true);
        expect(rushedCues(compiled, 1).size).toBe(0);
    });

    it("draws it in the lane with a warning's edge, and it still plays", () => {
        const first = toss(8, 2);
        const second = toss(10, 2);
        const shown = compileShowCues(MARCHERS, BEATS, [first, second]);
        const piece = positionLane({ ...shown, cues: [first, second] })
            .rows.flatMap((r) => r.pieces)
            .find((p) => p.cueId === second.id);
        expect(piece).toMatchObject({ rushed: 1 });
        expect(piece?.unfit).toBeUndefined();
    });
});

describe("each fix clears the mark, by the planner the 3D View plays from", () => {
    const cases: [string, () => DatabaseCue[], number][] = [
        [
            "drop spin into a toss",
            () => [
                cue(8, "rifle.dropSpin", [1], { length: 2 }),
                toss(10, 4, [1], 3),
            ],
            1,
        ],
        ["toss on a catch", () => [toss(8, 2), toss(10, 2)], 1],
        [
            "two-loop spin into a toss",
            () => [
                cue(6, "rifle.dropSpin", [1], { length: 4 }),
                toss(10, 3, [1], 3),
            ],
            1,
        ],
        [
            "parallel toss on a catch",
            () => [
                toss(8, 2),
                cue(10, "rifle.parallelToss", [1], {
                    length: 2,
                    settings: { turns: 1 },
                }),
            ],
            1,
        ],
    ];
    for (const [name, make, index] of cases)
        it(`${name}: every fix offered leaves no mark, and no new one`, () => {
            const cues = make();
            const target = cues[index]!;
            const show = showOf(cues);
            const shown = compileShowCues(MARCHERS, BEATS, cues);
            const marked = markedPerformers(shown, target);
            const ids = [...marked.prep, ...marked.tooShort];
            expect(ids).toEqual([1]);
            const fixes = positionFixes({
                show,
                targets: [{ cueId: target.id, marcherIds: ids }],
                labelFor,
            });
            expect(fixes.length).toBeGreaterThan(0);
            const was = marks(cues, 1);
            for (const fix of fixes) {
                const after = previewCueEdit(cues, fix.edit);
                const left = marks(after, 1);
                const fixed = fixedCueFor(after, fix, 1, target.value)!;
                expect(fixed).toBeDefined();
                expect(
                    left.filter((m) => m.startsWith(`${fixed.id}:`)),
                ).toEqual([]);
                expect(left.every((m) => was.includes(m))).toBe(true);
                // a catch moves only when the designer chose Start it later
                if (fix.kind !== "later")
                    expect(catchesOf(after, 1)).toEqual(catchesOf(cues, 1));
                else
                    expect(fix.catchMoves).toBe(
                        target.value.toLowerCase().includes("toss"),
                    );
            }
        });

    it("offers what fits each case, and nothing that would move a catch unasked", () => {
        const kinds = (cues: DatabaseCue[], index: number) =>
            positionFixes({
                show: showOf(cues),
                targets: [{ cueId: cues[index]!.id, marcherIds: [1] }],
                labelFor,
            }).map((f) => f.kind);
        // a toss before it is never shortened: its catch would move
        expect(kinds([toss(8, 2), toss(10, 2)], 1)).not.toContain(
            "shortenBefore",
        );
        // a spin with a loop to spare gives up a count
        expect(
            kinds(
                [
                    cue(6, "rifle.dropSpin", [1], { length: 4 }),
                    toss(10, 3, [1], 3),
                ],
                1,
            ),
        ).toContain("shortenBefore");
        // a flag's drop spin of one loop (two counts) has nothing to give: a count less won't turn
        const flagToss = { length: 2, settings: { turns: 1 } };
        expect(
            positionFixes({
                show: showOf([
                    cue(8, "flag.dropSpin", [4], { length: 2 }),
                    cue(10, "flag.toss", [4], flagToss),
                ]),
                targets: [{ cueId: nextId - 1, marcherIds: [4] }],
                labelFor,
            }).map((f) => f.kind),
        ).toEqual(["later"]);
        expect(
            positionFixes({
                show: showOf([cue(10, "flag.dropSpin", [4], { length: 1 })]),
                targets: [{ cueId: nextId - 1, marcherIds: [4] }],
                labelFor,
            }).map((f) => f.kind),
        ).toEqual(["lengthen"]);
    });

    it("Start it later moves the toss by the counts its prep needs, and says the catch moves", () => {
        const first = toss(8, 2);
        const second = toss(10, 2);
        const fix = planPositionFix({
            show: showOf([first, second]),
            kind: "later",
            targets: [{ cueId: second.id, marcherIds: [1] }],
            labelFor,
        })!;
        expect(fix).toMatchObject({
            counts: 1,
            start: 11,
            end: 13,
            catchMoves: true,
        });
        expect(fix.edit.modifiedCues).toEqual([
            { id: second.id, beatId: beatOf(11) },
        ]);
    });

    it("Fewer turns throws it later by a lower number and keeps its catch", () => {
        const first = toss(8, 2);
        const second = toss(10, 6, [1], 4);
        const fix = planPositionFix({
            show: showOf([first, second]),
            kind: "fewerTurns",
            targets: [{ cueId: second.id, marcherIds: [1] }],
            labelFor,
        })!;
        expect(fix).toMatchObject({ start: 11, end: 14, catchMoves: false });
        expect(fix.turns!.from).toBe(6);
        expect(fix.turns!.to).toBeLessThan(6);
        const after = previewCueEdit([first, second], fix.edit);
        const changed = after.find((c) => c.id === second.id)!;
        expect(countOf(changed.beatId) + changed.length!).toBe(14);
        expect(tossNumberOf(changed)).toBe(fix.turns!.to);
    });

    it("Shorten what's before it ends the spin sooner and nothing else", () => {
        const spin = cue(6, "rifle.dropSpin", [1], { length: 4 });
        const after = toss(10, 3, [1], 3);
        const fix = planPositionFix({
            show: showOf([spin, after]),
            kind: "shortenBefore",
            targets: [{ cueId: after.id, marcherIds: [1] }],
            labelFor,
        })!;
        expect(fix.before).toMatchObject({ cueId: spin.id, from: 4, to: 3 });
        expect(fix.edit).toEqual({
            modifiedCues: [{ id: spin.id, length: 3 }],
            deletedCueIds: [],
            newCues: [],
        });
    });

    it("Lengthen gives a too-short spin the shortest length that plays whole", () => {
        const spin = cue(10, "flag.dropSpin", [4], { length: 1 });
        const fix = planPositionFix({
            show: showOf([spin]),
            kind: "lengthen",
            targets: [{ cueId: spin.id, marcherIds: [4] }],
            labelFor,
        })!;
        expect(fix.length).toEqual({ from: 1, to: 2 });
        const after = previewCueEdit([spin], fix.edit);
        expect(marks(after, 4)).toEqual([]);
    });

    it("isn't offered where it has no room: the next cue is in the way", () => {
        const first = toss(8, 2);
        const second = toss(10, 2);
        const next = cue(12, "rifle.vertical", [1]);
        expect(
            planPositionFix({
                show: showOf([first, second, next]),
                kind: "later",
                targets: [{ cueId: second.id, marcherIds: [1] }],
                labelFor,
            }),
        ).toBeNull();
    });
});

describe("for some of a cue's performers", () => {
    it("fixes just them: the rest keep the cue as it is", () => {
        // 1 tossed on 8 and throws again on its catch; 2 and 3 are free
        const first = toss(8, 2, [1]);
        const shared = toss(10, 2, [1, 2, 3]);
        const cues = [first, shared];
        const shown = compileShowCues(MARCHERS, BEATS, cues);
        expect(markedPerformers(shown, shared).prep).toEqual([1]);
        const fix = planPositionFix({
            show: showOf(cues),
            kind: "later",
            targets: [{ cueId: shared.id, marcherIds: [1] }],
            labelFor: (ids) => ids.join(","),
        })!;
        expect(fix.edit.modifiedCues).toEqual([
            { id: shared.id, marcherIds: [2, 3], label: "2,3" },
        ]);
        expect(fix.edit.newCues).toMatchObject([
            { beatId: beatOf(11), marcherIds: [1], length: 2, label: "1" },
        ]);
        const after = previewCueEdit(cues, fix.edit);
        expect(catchesOf(after, 2)).toEqual(catchesOf(cues, 2));
        expect(marks(after, 1)).toEqual([]);
    });
});

describe("a ripple's marked steps", () => {
    it("are found when more than one step is marked", () => {
        // everyone spins 6–8, then a toss ripples through them a count apart from 8
        const spin = cue(6, "rifle.dropSpin", [1, 2, 3], { length: 2 });
        const steps = [8, 9, 10].map((c, i) => toss(c, 2, [i + 1]));
        const cues = [spin, ...steps];
        const shown = compileShowCues(MARCHERS, BEATS, cues);
        // only the first step goes on the spin's last click: its own fix is enough
        expect(markedPerformers(shown, steps[0]!).prep).toEqual([1]);
        expect(
            markedRippleSteps(showOf(cues), shown, steps[2]!.id, "prep"),
        ).toEqual([]);
    });

    it("are fixed in one go, as one write that clears every one", () => {
        // a toss ripples through them a count apart from 4, each caught 4 counts later; a second
        // ripples after it, each step thrown right on that step's catch
        const first = [4, 5, 6].map((c, i) => toss(c, 2, [i + 1], 4));
        const wave = [8, 9, 10].map((c, i) => toss(c, 2, [i + 1]));
        const cues = [...first, ...wave];
        const shown = compileShowCues(MARCHERS, BEATS, cues);
        const targets = markedRippleSteps(
            showOf(cues),
            shown,
            wave[1]!.id,
            "prep",
        );
        expect(targets.map((t) => t.marcherIds)).toEqual([[1], [2], [3]]);
        const fix = planPositionFix({
            show: showOf(cues),
            kind: "later",
            targets,
            labelFor,
            before: shown,
        })!;
        expect(fix.edit.modifiedCues).toEqual(
            wave.map((c, i) => ({ id: c.id, beatId: beatOf(9 + i) })),
        );
        const after = previewCueEdit(cues, fix.edit);
        for (const m of [1, 2, 3]) expect(marks(after, m)).toEqual([]);
    });
});

describe("fixes at boundaries", () => {
    const fixesFor = (cues: DatabaseCue[], target: DatabaseCue) =>
        positionFixes({
            show: showOf(cues),
            targets: [{ cueId: target.id, marcherIds: target.marcherIds }],
            labelFor,
        });

    it("marks a toss on the handoff count but not a count later", () => {
        const rifle = cue(8, "equipment.rifle", [4], { type: "equipment" });
        const on = toss(8, 2, [4]);
        expect([...rushedCues(compiledOf([rifle, on]), 4)]).toEqual([
            [on.id, 1],
        ]);
        expect(fixesFor([rifle, on], on).map((f) => f.kind)).toContain("later");
        expect(rushedCues(compiledOf([rifle, toss(9, 2, [4])]), 4).size).toBe(
            0,
        );
    });

    it("can move a first-count toss but never suggests a catch beyond the show", () => {
        const first = toss(0, 4);
        expect(
            fixesFor([first], first).find((f) => f.kind === "later")?.start,
        ).toBe(1);
        const last = toss(31, 6, [1], 4);
        expect(fixesFor([toss(29, 2), last], last)).toEqual([]);
    });

    it("Start it later leaves a toss it had cut short alone, which then plays its own length", () => {
        const prev = toss(4, 6, [1], 5);
        const next = toss(7, 5, [1], 4);
        const later = fixesFor([prev, next], next).find(
            (f) => f.kind === "later",
        )!;
        expect(later.edit).toEqual({
            deletedCueIds: [],
            modifiedCues: [{ id: next.id, beatId: beatOf(10) }],
            newCues: [],
        });
        expect(catchesOf(previewCueEdit([prev, next], later.edit), 1)).toEqual([
            9, 14,
        ]);
    });

    it("never offers fewer turns on top of another cue that cuts the toss short", () => {
        const target = toss(8, 6, [1], 4);
        const next = toss(9, 2);
        expect(
            fixesFor([toss(6, 2), target, next], target).map((f) => f.kind),
        ).not.toContain("fewerTurns");
    });

    it("fixes some of a cue's performers where it shares its count with an older cue", () => {
        const under = cue(8, "rifle.rightShoulder", [1]);
        const spin = cue(8, "rifle.dropSpin", [1, 2], { length: 1 });
        const lengthen = planPositionFix({
            show: showOf([under, spin]),
            kind: "lengthen",
            targets: [{ cueId: spin.id, marcherIds: [1] }],
            labelFor,
        })!;
        expect(lengthen.edit.newCues).toHaveLength(1);
        const after = previewCueEdit([under, spin], lengthen.edit);
        expect(marks(after, 1)).toEqual([]);
        // the database numbers the copy after every stored cue, so it wins the count, as the spin did
        expect(after.at(-1)!.id).toBeGreaterThan(spin.id);
    });

    it("does not omit a deleted target or fix a partial wave when its last step has no room", () => {
        const wave = [toss(29, 2), toss(30, 2, [2])];
        const cues = [toss(27, 2), toss(28, 2, [2]), ...wave];
        const targets = wave.map(({ id, marcherIds }) => ({
            cueId: id,
            marcherIds,
        }));
        for (const beats of [BEATS, BEATS.slice(0, -2)]) {
            expect(
                planPositionFix({
                    show: { ...showOf(cues), beats },
                    kind: "later",
                    targets,
                    labelFor,
                }),
            ).toBeNull();
        }
    });
});
