// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    BUILTIN_PRESETS,
    BUILTIN_RIGS,
    cameraAt,
    type CameraPose,
    type CinemaContext,
} from "@openmarch/core";
import {
    cameraPresetJsonSchema,
    cameraShotValuesSchema,
    cinemaShotsFromStored,
    FALLBACK_RIG,
    formatStoredRig,
    parseStoredRig,
    shotValuesOfBuiltinPreset,
    storedSubjectSchema,
    type StoredCameraShot,
    type TrackSources,
} from "../cameraTrack";

const livePose: CameraPose = {
    position: [0, 12, 30],
    target: [0, 0, -20],
    fovDeg: 30,
};
const storedPose: CameraPose = {
    position: [5, 6, 7],
    target: [1, 0, -10],
    fovDeg: 40,
};

/** Beat ids 10, 11, 12, ... on counts 0, 1, 2, ..., two counts a second. */
const sources = (over: Partial<TrackSources> = {}): TrackSources => ({
    countOfBeat: (beatId) => (beatId >= 10 ? beatId - 10 : undefined),
    countToMs: (count) => count * 500,
    currentVenue: "college",
    livePose: () => null,
    presetRig: () => undefined,
    ...over,
});

const shot = (over: Partial<StoredCameraShot> = {}): StoredCameraShot => ({
    id: 1,
    beatId: 10,
    marcherIds: [],
    ...cameraShotValuesSchema.parse({
        rig: "builtin:pressBox",
        subject: { kind: "band" },
        tightness: "medium",
        move: "hold",
        transition: "cut",
    }),
    ...over,
});

describe("the stored rig", () => {
    it("reads each of its four forms", () => {
        expect(parseStoredRig("builtin:yard25")).toEqual({
            kind: "builtin",
            id: "yard25",
        });
        expect(parseStoredRig("kit:pressBox")).toEqual({
            kind: "kit",
            id: "pressBox",
        });
        expect(parseStoredRig("view:view2")).toEqual({
            kind: "view",
            id: "view2",
        });
        expect(parseStoredRig("show:7")).toEqual({ kind: "show", presetId: 7 });
    });

    it("writes what it reads", () => {
        for (const text of [
            "builtin:topDown",
            "kit:a:b",
            "view:view1",
            "show:12",
        ])
            expect(formatStoredRig(parseStoredRig(text)!)).toBe(text);
    });

    it("knows every built-in rig", () => {
        for (const id of Object.keys(BUILTIN_RIGS))
            expect(parseStoredRig(`builtin:${id}`)).not.toBeNull();
    });

    it("refuses anything else", () => {
        for (const text of [
            "",
            "pressBox",
            "builtin:",
            "builtin:blimp",
            "kit:",
            "show:0",
            "show:1.5",
            "show:abc",
            "drone:1",
        ])
            expect(parseStoredRig(text), text).toBeNull();
    });
});

describe("shot values", () => {
    const base = {
        rig: "builtin:pressBox",
        subject: { kind: "band" },
        tightness: "medium",
        move: "hold",
        transition: "cut",
    };

    it("fill in empty settings, the default transition length and no notes", () => {
        expect(cameraShotValuesSchema.parse(base)).toEqual({
            ...base,
            rigSettings: {},
            moveSettings: {},
            transitionLength: null,
            notes: null,
        });
    });

    it("take every subject kind", () => {
        for (const subject of [
            { kind: "band" },
            { kind: "center" },
            { kind: "section", section: "Trumpet" },
            { kind: "tag", tagId: 3 },
            { kind: "set" },
            { kind: "marcher", marcherId: 9 },
            { kind: "region", minX: -10, maxX: 10, minZ: -30, maxZ: 0 },
            { kind: "spot", x: 4, z: -12 },
        ])
            expect(storedSubjectSchema.parse(subject)).toEqual(subject);
    });

    it("keep a set's marchers out of the subject", () => {
        expect(
            storedSubjectSchema.parse({ kind: "set", marcherIds: [1, 2] }),
        ).toEqual({ kind: "set" });
    });

    it("refuse words the Director doesn't know", () => {
        for (const bad of [
            { rig: "blimp" },
            { subject: { kind: "everyone" } },
            { tightness: "huge" },
            { move: "barrelRoll" },
            { transition: "wipe" },
            { transitionLength: 0 },
            { transitionLength: 1.5 },
            { moveSettings: { amount: "a lot" } },
            { rigSettings: { side: 3 } },
        ])
            expect(
                cameraShotValuesSchema.safeParse({ ...base, ...bad }).success,
                JSON.stringify(bad),
            ).toBe(false);
    });

    it("store every built-in preset", () => {
        for (const preset of BUILTIN_PRESETS) {
            const values = shotValuesOfBuiltinPreset(preset);
            expect(parseStoredRig(values.rig)).toEqual(preset.shot.rig);
            expect(values.move).toBe(preset.shot.move);
            expect(values.transition).toBe(preset.shot.transition);
        }
    });
});

describe("a show preset", () => {
    it("holds any of a shot's parts, or none", () => {
        expect(cameraPresetJsonSchema.parse({})).toEqual({});
        expect(
            cameraPresetJsonSchema.parse({
                rig: "builtin:lowSideline",
                move: "track",
                moveSettings: { meters: 30 },
            }),
        ).toEqual({
            rig: "builtin:lowSideline",
            move: "track",
            moveSettings: { meters: 30 },
        });
        expect(cameraPresetJsonSchema.safeParse({ move: "spin" }).success).toBe(
            false,
        );
    });
});

describe("cinemaShotsFromStored", () => {
    it("puts each shot on its count's time", () => {
        const track = cinemaShotsFromStored(
            [shot({ id: 1, beatId: 10 }), shot({ id: 2, beatId: 18 })],
            sources(),
        );
        expect(track.map((s) => [s.id, s.startMs])).toEqual([
            ["1", 0],
            ["2", 4000],
        ]);
    });

    it("orders by count, then by id, whatever order the rows come in", () => {
        const track = cinemaShotsFromStored(
            [
                shot({ id: 5, beatId: 14 }),
                shot({ id: 9, beatId: 12 }),
                shot({ id: 2, beatId: 14 }),
            ],
            sources(),
        );
        expect(track.map((s) => s.id)).toEqual(["9", "2", "5"]);
    });

    it("measures a transition in counts from the shot's start", () => {
        const [cut, smooth] = cinemaShotsFromStored(
            [
                shot({ id: 1 }),
                shot({
                    id: 2,
                    beatId: 18,
                    transition: "smooth",
                    transitionLength: 2,
                }),
            ],
            sources(),
        );
        expect(cut.transitionMs).toBeUndefined();
        expect(smooth.transitionMs).toBe(1000);
    });

    it("leaves out a shot whose beat is gone", () => {
        expect(
            cinemaShotsFromStored(
                [shot({ id: 1, beatId: 3 }), shot({ id: 2, beatId: 11 })],
                sources(),
            ).map((s) => s.id),
        ).toEqual(["2"]);
    });

    it("gives a set its marchers from the join rows", () => {
        const [set] = cinemaShotsFromStored(
            [shot({ subject: { kind: "set" }, marcherIds: [4, 8] })],
            sources(),
        );
        expect(set.subject).toEqual({ kind: "set", marcherIds: [4, 8] });
    });

    it("passes a built-in rig's field terms through", () => {
        const [side2] = cinemaShotsFromStored(
            [
                shot({
                    rig: "builtin:yard25",
                    rigSettings: { side: 2, heightM: 9 },
                }),
            ],
            sources(),
        );
        expect(side2.rig).toEqual({ kind: "builtin", id: "yard25" });
        expect(side2.rigSettings).toMatchObject({ side: 2, heightM: 9 });
    });

    describe("a venue camera or saved view", () => {
        const kitShot = (rigSettings: StoredCameraShot["rigSettings"]) =>
            shot({ rig: "kit:pressBox", rigSettings });
        const rigOf = (s: StoredCameraShot, over: Partial<TrackSources>) =>
            cinemaShotsFromStored([s], sources(over))[0].rig;
        const live: Partial<TrackSources> = {
            livePose: (camera) =>
                camera.kind === "kit" && camera.id === "pressBox"
                    ? livePose
                    : null,
        };

        it("plays from where the camera is now, in the venue it came from", () => {
            expect(
                rigOf(kitShot({ pose: storedPose, venue: "college" }), live),
            ).toEqual({ kind: "pose", pose: livePose });
        });

        it("plays from its stored pose after the show changes venue", () => {
            expect(
                rigOf(kitShot({ pose: storedPose, venue: "gym" }), live),
            ).toEqual({ kind: "pose", pose: storedPose });
        });

        it("plays from its stored pose once the camera is gone", () => {
            expect(
                rigOf(
                    shot({
                        rig: "view:view3",
                        rigSettings: { pose: storedPose, venue: "college" },
                    }),
                    live,
                ),
            ).toEqual({ kind: "pose", pose: storedPose });
        });

        it("falls back to the press box with no camera and no stored pose", () => {
            expect(rigOf(kitShot({}), {})).toEqual(FALLBACK_RIG);
        });
    });

    describe("a show preset's rig", () => {
        it("is the rig the preset names", () => {
            const [s] = cinemaShotsFromStored(
                [shot({ rig: "show:4" })],
                sources({
                    presetRig: (id) =>
                        id === 4 ? "builtin:endZone" : undefined,
                }),
            );
            expect(s.rig).toEqual({ kind: "builtin", id: "endZone" });
        });

        it("falls back to the press box when the preset is gone, names no rig, or names another preset", () => {
            for (const presetRig of [undefined, "show:5"]) {
                const [s] = cinemaShotsFromStored(
                    [shot({ rig: "show:4" })],
                    sources({ presetRig: () => presetRig }),
                );
                expect(s.rig).toEqual(FALLBACK_RIG);
            }
        });
    });

    it("lets the newer of two shots on one count win in cameraAt", () => {
        const ctx: CinemaContext = {
            footprint: { minX: -54.86, maxX: 54.86, minZ: -48.77, maxZ: 0 },
            stepMeters: 0.5715,
            aspect: 16 / 9,
            subjectPoints: () => [{ x: 0, z: -20 }],
        };
        const track = cinemaShotsFromStored(
            [
                shot({ id: 7, beatId: 14, rig: "builtin:topDown" }),
                shot({ id: 3, beatId: 14 }),
                shot({ id: 1, beatId: 10 }),
            ],
            sources(),
        );
        expect(cameraAt(1000, track, ctx).shotId).toBe("1");
        expect(cameraAt(2000, track, ctx).shotId).toBe("7");
    });
});

describe("locked-off and following shots", () => {
    const sources: TrackSources = {
        countOfBeat: (beatId) => beatId,
        countToMs: (count) => count * 500,
        currentVenue: null,
        livePose: () => null,
        presetRig: () => undefined,
    };
    const stored = (
        id: number,
        rigSettings: Record<string, unknown>,
    ): StoredCameraShot => ({
        id,
        beatId: id * 8,
        marcherIds: [],
        ...cameraShotValuesSchema.parse({
            rig: "builtin:pressBox",
            rigSettings,
            subject: { kind: "band" },
            tightness: "medium",
            move: "hold",
            transition: "cut",
        }),
    });

    it("locks a shot off unless it asks to follow", () => {
        const [plain, following, side] = cinemaShotsFromStored(
            [
                stored(1, {}),
                stored(2, { follow: true }),
                stored(3, { side: 2, follow: false }),
            ],
            sources,
        );
        expect(plain!.locked).toBe(true);
        expect(following!.locked).toBe(false);
        expect(side!.locked).toBe(true);
        // The choice is not a rig setting core reads
        expect(following!.rigSettings).not.toHaveProperty("follow");
    });

    it("stores every built-in preset locked off", () => {
        for (const preset of BUILTIN_PRESETS)
            expect(
                shotValuesOfBuiltinPreset(preset).rigSettings.follow,
            ).toBeUndefined();
    });
});
