// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cameraShotValuesSchema } from "@/view3d/core/cameraTrack";
import {
    blockLabel,
    rigFollows,
    rigName,
    subjectCount,
    subjectName,
    whyLine,
    type ShotNames,
    type Translate,
} from "../shotText";
import { presetCards, presetOfShot, shotFromCard } from "../presetCards";

/** Shows the key and its arguments, so the test reads what was asked for, not the English. */
const t: Translate = (key, params) =>
    params ? `${key}${JSON.stringify(params)}` : key;

const names: ShotNames = {
    marcherCount: 148,
    marcherLabel: (id) => (id < 100 ? `T${id}` : undefined),
    tagName: (id) => (id === 7 ? "Soloists" : undefined),
    sectionCount: (section) => (section === "Trumpet" ? 42 : 0),
    tagCount: (id) => (id === 7 ? 3 : 0),
    savedViewName: (id) => (id === "v1" ? "Drum major" : undefined),
    presetName: (id) => (id === 2 ? "Brass push" : undefined),
};

const shot = (
    values: Record<string, unknown> = {},
    marcherIds: number[] = [],
) => ({
    ...cameraShotValuesSchema.parse({
        rig: "builtin:pressBox",
        subject: { kind: "band" },
        tightness: "medium",
        move: "hold",
        transition: "cut",
        ...values,
    }),
    marcherIds,
});

describe("rigName", () => {
    it("names a built-in rig, with its side when it has one", () => {
        expect(rigName("builtin:pressBox", {}, names, t)).toBe(
            "cinema.rig.pressBox",
        );
        expect(rigName("builtin:yard25", { side: 2 }, names, t)).toBe(
            'cinema.rig.withSide{"rig":"cinema.rig.yard25","side":2}',
        );
        expect(rigName("builtin:endZone", {}, names, t)).toContain('"side":1');
    });

    it("names a saved view and a preset by the show's names", () => {
        expect(rigName("view:v1", {}, names, t)).toBe("Drum major");
        expect(rigName("view:gone", {}, names, t)).toBe("cinema.rig.savedView");
        expect(rigName("show:2", {}, names, t)).toBe("Brass push");
        expect(rigName("kit:pressBox", {}, names, t)).toBe(
            "cinema.rig.venueCamera",
        );
    });
});

describe("subjects", () => {
    it("names each kind", () => {
        expect(subjectName({ kind: "band" }, [], names, t)).toBe(
            "cinema.subject.band",
        );
        expect(
            subjectName({ kind: "section", section: "Trumpet" }, [], names, t),
        ).toBe("Trumpet");
        expect(subjectName({ kind: "tag", tagId: 7 }, [], names, t)).toBe(
            "Soloists",
        );
        expect(subjectName({ kind: "tag", tagId: 8 }, [], names, t)).toBe(
            "cinema.subject.deletedTag",
        );
        expect(subjectName({ kind: "set" }, [1, 2, 3], names, t)).toBe(
            'cinema.subject.set{"count":3}',
        );
        expect(
            subjectName({ kind: "marcher", marcherId: 4 }, [], names, t),
        ).toBe("T4");
        expect(
            subjectName({ kind: "marcher", marcherId: 400 }, [], names, t),
        ).toBe("cinema.subject.deletedMarcher");
    });

    it("counts who the subject is", () => {
        expect(subjectCount({ kind: "band" }, [], names)).toBe(148);
        expect(
            subjectCount({ kind: "section", section: "Trumpet" }, [], names),
        ).toBe(42);
        expect(subjectCount({ kind: "tag", tagId: 7 }, [], names)).toBe(3);
        // A deleted marcher no longer counts
        expect(subjectCount({ kind: "set" }, [1, 2, 300], names)).toBe(2);
        expect(
            subjectCount({ kind: "spot", x: 0, z: 0 }, [], names),
        ).toBeNull();
    });
});

describe("blockLabel", () => {
    it("reads rig, subject and move, and leaves a hold unnamed", () => {
        expect(blockLabel(shot(), names, t)).toBe(
            "cinema.rig.pressBox · cinema.subject.band",
        );
        expect(
            blockLabel(
                shot({
                    move: "pushIn",
                    subject: { kind: "section", section: "Trumpet" },
                }),
                names,
                t,
            ),
        ).toBe("cinema.rig.pressBox · Trumpet · cinema.move.pushIn");
    });
});

describe("whyLine", () => {
    it("says what a fixed camera frames, from where", () => {
        expect(whyLine(shot(), names, 500, t)).toBe(
            'cinema.why.framing{"who":"cinema.why.subject{\\"subject\\":\\"cinema.subject.band\\",\\"count\\":148}","tightness":"cinema.why.tightness.medium","rig":"cinema.rig.pressBox"}',
        );
    });

    it("says who a following camera follows, and its lead in counts", () => {
        expect(rigFollows("builtin:follow")).toBe(true);
        expect(rigFollows("builtin:pressBox")).toBe(false);
        const line = whyLine(
            shot({
                rig: "builtin:follow",
                subject: { kind: "section", section: "Trumpet" },
            }),
            names,
            500,
            t,
        );
        expect(line).toContain("cinema.why.following");
        // 250 ms of lead at 500 ms a count
        expect(line).toContain('"lead":0.5');
        expect(line).toContain('\\"count\\":42');
    });

    it("says so when the subject is nobody", () => {
        const line = whyLine(
            shot({ subject: { kind: "tag", tagId: 99 } }),
            names,
            500,
            t,
        );
        expect(line).toContain("cinema.why.nobody");
        expect(line).toContain("cinema.subject.deletedTag");
    });
});

describe("palette cards", () => {
    const cards = presetCards(
        [{ id: 3, name: "Brass push", preset: { move: "pushIn" } }],
        t,
    );

    it("lists the built-in presets, then the show's", () => {
        expect(cards[0]).toMatchObject({
            key: "builtin:box",
            name: "cinema.preset.box",
        });
        expect(cards[cards.length - 1]).toMatchObject({
            key: "show:3",
            name: "Brass push",
            showPresetId: 3,
        });
    });

    it("makes a new shot from a card", () => {
        const yard25R = cards.find((card) => card.key === "builtin:yard25R")!;
        const { marcherIds, ...values } = shot({
            rig: "builtin:yard25",
            rigSettings: { side: 2 },
        });
        expect(shotFromCard(yard25R)).toEqual({ values, marcherIds });
    });

    it("fills a partial preset from the press box for a new shot", () => {
        const { values } = shotFromCard(cards[cards.length - 1]!);
        expect(values).toMatchObject({
            rig: "builtin:pressBox",
            move: "pushIn",
            subject: { kind: "band" },
        });
    });

    it("replaces a shot's camera work and keeps who it is about and its notes", () => {
        const current = shot(
            {
                rig: "builtin:yard25",
                rigSettings: { side: 2 },
                subject: { kind: "set" },
                move: "track",
                moveSettings: { meters: 30 },
                transition: "smooth",
                transitionLength: 4,
                notes: "Brass hit",
            },
            [4, 5],
        );
        const topDown = cards.find((card) => card.key === "builtin:topDown")!;
        const { values, marcherIds } = shotFromCard(topDown, current);
        expect(values).toMatchObject({
            rig: "builtin:topDown",
            rigSettings: {},
            subject: { kind: "set" },
            move: "hold",
            moveSettings: {},
            transition: "craneThrough",
            transitionLength: null,
            notes: "Brass hit",
        });
        expect(marcherIds).toEqual([4, 5]);
    });

    it("takes the card's subject when the shot was only about the whole band", () => {
        const closeUp = cards.find((card) => card.key === "builtin:closeUp")!;
        expect(shotFromCard(closeUp, shot()).values.subject).toEqual({
            kind: "center",
        });
    });

    it("keeps the shot's own rig for a preset that names none", () => {
        const current = shot({
            rig: "builtin:yard25",
            rigSettings: { side: 2 },
        });
        const { values } = shotFromCard(cards[cards.length - 1]!, current);
        expect(values).toMatchObject({
            rig: "builtin:yard25",
            rigSettings: { side: 2 },
            move: "pushIn",
        });
    });

    it("saves a shot's camera work without its subject or notes", () => {
        const preset = presetOfShot(
            shot({ subject: { kind: "tag", tagId: 7 }, notes: "x" }),
        );
        expect(preset).not.toHaveProperty("subject");
        expect(preset).not.toHaveProperty("notes");
        expect(preset.rig).toBe("builtin:pressBox");
    });
});
