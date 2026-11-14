// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cameraShotValuesSchema } from "@/view3d/core/cameraTrack";
import {
    blockLabel,
    clipText,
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

describe("a clip's words", () => {
    it("names the angle, with who it shows under it", () => {
        expect(clipText(shot(), names, t)).toEqual({
            angle: "cinema.rig.pressBox",
            detail: "cinema.subject.band",
        });
        expect(
            clipText(
                shot({
                    move: "pushIn",
                    subject: { kind: "section", section: "Trumpet" },
                }),
                names,
                t,
            ),
        ).toEqual({
            angle: "cinema.rig.pressBox",
            detail: 'cinema.clip.detailWithMove{"subject":"Trumpet","move":"cinema.move.pushIn"}',
        });
    });

    it("reads in one line for a tooltip", () => {
        expect(blockLabel(shot(), names, t)).toBe(
            'cinema.clip.label{"angle":"cinema.rig.pressBox","detail":"cinema.subject.band"}',
        );
    });
});

describe("whyLine", () => {
    it("says a locked-off shot is locked on its subject at its first count", () => {
        expect(whyLine(shot(), names, 16, 500, t)).toBe(
            'cinema.why.locked{"rig":"cinema.rig.pressBox","who":"cinema.subject.band","count":16}',
        );
        expect(whyLine(shot(), names, undefined, 0, t)).toBe(
            'cinema.why.lockedNoCount{"rig":"cinema.rig.pressBox","who":"cinema.subject.band"}',
        );
    });

    it("says who a following shot follows, and its lead in counts", () => {
        const line = whyLine(
            shot({
                rig: "builtin:follow",
                rigSettings: { follow: true },
                subject: { kind: "section", section: "Trumpet" },
            }),
            names,
            16,
            500,
            t,
        );
        // 250 ms of lead at 500 ms a count
        expect(line).toBe(
            'cinema.why.following{"rig":"cinema.rig.follow","who":"Trumpet","lead":0.5}',
        );
    });

    it("adds the camera move when the shot has one", () => {
        expect(whyLine(shot({ move: "orbit" }), names, 16, 500, t)).toContain(
            'cinema.why.withMove{"line":"cinema.why.locked',
        );
    });

    it("says so when the subject is nobody", () => {
        const line = whyLine(
            shot({ subject: { kind: "tag", tagId: 99 } }),
            names,
            16,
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

    it("lists the still angles first, then the ones with a camera move, the show's among them", () => {
        expect(cards[0]).toMatchObject({
            key: "builtin:box",
            name: "cinema.preset.box",
            kind: "angle",
        });
        expect(cards[cards.length - 1]).toMatchObject({
            key: "show:3",
            name: "Brass push",
            showPresetId: 3,
            kind: "move",
        });
        const kinds = cards.map((card) => card.kind);
        expect(kinds.lastIndexOf("angle")).toBeLessThan(kinds.indexOf("move"));
        // Keys 1 to 8 are the built-in angles
        expect(kinds.slice(0, 8).every((kind) => kind === "angle")).toBe(true);
    });

    it("makes every built-in card a locked-off angle that cuts in", () => {
        for (const card of cards.filter((c) => c.key.startsWith("builtin:"))) {
            const { values } = shotFromCard(card);
            expect(values.transition).toBe("cut");
            expect(values.rigSettings.follow).toBeUndefined();
            expect(values.move === "hold").toBe(card.kind === "angle");
        }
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
            transition: "cut",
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
