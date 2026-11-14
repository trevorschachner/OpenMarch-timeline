/**
 * The show's camera track as it is stored (ADR 0015): the Director's shots in
 * `camera_shots`, a hand-picked set's marchers in `camera_shot_marchers`, and
 * the show's own saved shots in `camera_presets`.
 *
 * A stored shot names its beat, not a time, and its rig as text:
 *
 * - `builtin:<id>`: a built-in rig, written in field terms, so it fits any
 *   field and venue;
 * - `kit:<id>`: one of the venue's own cameras;
 * - `view:<id>`: one of the show's saved views;
 * - `show:<id>`: the rig of one of the show's presets.
 *
 * Venue cameras and saved views live in `view3d_cameras`, outside the undo
 * history and per venue. So a shot on one keeps the pose it had and the venue
 * it belonged to in its rig settings, and plays from that pose once the
 * camera is gone or the show is in another venue.
 *
 * {@link cinemaShotsFromStored} turns stored shots into the shots
 * `cameraAt` plays. Plain TypeScript and zod only, like the rest of
 * `view3d/core/`.
 */
import * as z from "zod";
import {
    BUILTIN_RIGS,
    DEFAULT_TRANSITION_MS,
    MOVE_DEFAULTS,
    TIGHTNESS_SCALE,
    shotsFromCounts,
    type BuiltinRigId,
    type CameraPose,
    type CinemaPreset,
    type CinemaShot,
    type CinemaShotInCounts,
    type CinemaSubject,
    type MoveId,
    type RigRef,
    type Tightness,
    type TransitionId,
} from "@openmarch/core";

// The vocabulary is core's: a rig, move or transition added there is valid
// here with no other change.
const keysOf = <K extends string>(record: Record<K, unknown>) =>
    Object.keys(record) as [K, ...K[]];
const BUILTIN_RIG_IDS = keysOf<BuiltinRigId>(BUILTIN_RIGS);

// ------------------------------------------------------------------- rig

export type StoredRig =
    | { kind: "builtin"; id: BuiltinRigId }
    | { kind: "kit"; id: string }
    | { kind: "view"; id: string }
    | { kind: "show"; presetId: number };

/** The rig a stored shot falls back to when its own can't be found. */
export const FALLBACK_RIG: RigRef = { kind: "builtin", id: "pressBox" };

/** Reads `camera_shots.rig`. Null when it isn't one of the four forms. */
export function parseStoredRig(text: string): StoredRig | null {
    const colon = text.indexOf(":");
    if (colon < 0) return null;
    const kind = text.slice(0, colon);
    const id = text.slice(colon + 1);
    if (id.length === 0) return null;
    switch (kind) {
        case "builtin":
            return (BUILTIN_RIG_IDS as string[]).includes(id)
                ? { kind, id: id as BuiltinRigId }
                : null;
        case "kit":
        case "view":
            return { kind, id };
        case "show":
            return /^[1-9]\d*$/.test(id)
                ? { kind, presetId: Number(id) }
                : null;
        default:
            return null;
    }
}

/** The text stored in `camera_shots.rig`. */
export function formatStoredRig(rig: StoredRig): string {
    return rig.kind === "show"
        ? `show:${rig.presetId}`
        : `${rig.kind}:${rig.id}`;
}

export const storedRigSchema = z
    .string()
    .refine((text) => parseStoredRig(text) !== null, "Unknown camera rig");

const pointSchema = z.tuple([z.number(), z.number(), z.number()]);

const poseSchema = z.object({
    position: pointSchema,
    target: pointSchema,
    fovDeg: z.number().positive().max(179),
});

/**
 * `camera_shots.rig_settings_json`. A built-in rig reads the field terms. A
 * venue camera or saved view reads `pose` and `venue`: where it was, and in
 * which venue, when the shot was made. Any rig reads `follow`.
 */
export const storedRigSettingsSchema = z.object({
    side: z.union([z.literal(1), z.literal(2)]).optional(),
    yardLine: z.number().min(0).max(100).optional(),
    heightM: z.number().optional(),
    backM: z.number().optional(),
    pose: poseSchema.optional(),
    venue: z.string().min(1).optional(),
    /**
     * The camera keeps following its subject through the shot. Left out (the
     * default) the shot is locked off, like a clip in an editor: its framing
     * is worked out once, at its first count, and held.
     */
    follow: z.boolean().optional(),
});
export type StoredRigSettings = z.infer<typeof storedRigSettingsSchema>;

// --------------------------------------------------------------- subject

/**
 * `camera_shots.subject_json`: core's subjects, except that a hand-picked
 * set's marchers are rows of `camera_shot_marchers`, so deleting a marcher
 * takes them out of the set.
 */
export const storedSubjectSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("band") }),
    z.object({ kind: z.literal("center") }),
    z.object({ kind: z.literal("section"), section: z.string().min(1) }),
    z.object({ kind: z.literal("tag"), tagId: z.number().int() }),
    z.object({ kind: z.literal("set") }),
    z.object({ kind: z.literal("marcher"), marcherId: z.number().int() }),
    z.object({
        kind: z.literal("region"),
        minX: z.number(),
        maxX: z.number(),
        minZ: z.number(),
        maxZ: z.number(),
    }),
    z.object({ kind: z.literal("spot"), x: z.number(), z: z.number() }),
]);
export type StoredSubject = z.infer<typeof storedSubjectSchema>;

// ------------------------------------------------------------------ shot

const shotShape = {
    rig: storedRigSchema,
    rigSettings: storedRigSettingsSchema,
    subject: storedSubjectSchema,
    tightness: z.enum(keysOf<Tightness>(TIGHTNESS_SCALE)),
    move: z.enum(keysOf<MoveId>(MOVE_DEFAULTS)),
    /** The move's own numbers, by name (see core's `MOVE_DEFAULTS`). */
    moveSettings: z.record(z.string(), z.number()),
    transition: z.enum(keysOf<TransitionId>(DEFAULT_TRANSITION_MS)),
    /** In counts from the shot's start; null is the transition's default. */
    transitionLength: z.number().int().min(1).nullable(),
};

/** What a shot says, apart from where it is on the timeline. */
export const cameraShotValuesSchema = z.object({
    ...shotShape,
    rigSettings: shotShape.rigSettings.default({}),
    moveSettings: shotShape.moveSettings.default({}),
    transitionLength: shotShape.transitionLength.default(null),
    notes: z.string().nullable().default(null),
});
export type CameraShotValues = z.infer<typeof cameraShotValuesSchema>;
/** {@link CameraShotValues} as given to a write: the defaults may be left out. */
export type CameraShotValuesInput = z.input<typeof cameraShotValuesSchema>;

/** A shot as stored: its values, its beat, and a hand-picked set's marchers. */
export interface StoredCameraShot extends CameraShotValues {
    id: number;
    beatId: number;
    /** The set's marchers, ascending. Empty unless the subject is a set. */
    marcherIds: number[];
}

// ---------------------------------------------------------------- preset

/**
 * `camera_presets.json`: any of a shot's parts. A part left out keeps the
 * shot's own.
 */
export const cameraPresetJsonSchema = z.object(shotShape).partial();
export type CameraPresetJson = z.infer<typeof cameraPresetJsonSchema>;

export interface StoredCameraPreset {
    id: number;
    name: string;
    preset: CameraPresetJson;
}

/** A built-in preset as shot values, to store a shot made from it. */
export function shotValuesOfBuiltinPreset(
    preset: CinemaPreset,
): CameraShotValues {
    const { rig, rigSettings, subject, tightness, move, moveSettings } =
        preset.shot;
    return cameraShotValuesSchema.parse({
        rig:
            rig.kind === "builtin"
                ? formatStoredRig(rig)
                : formatStoredRig({ kind: "builtin", id: "pressBox" }),
        rigSettings: {
            ...rigSettings,
            ...(rig.kind === "pose" ? { pose: rig.pose } : {}),
            ...(preset.shot.locked ? {} : { follow: true }),
        },
        subject: subject.kind === "set" ? { kind: "set" } : subject,
        tightness,
        move,
        moveSettings: moveSettings ?? {},
        transition: preset.shot.transition,
    });
}

// ------------------------------------------------- stored shots to shots

/** What the stored track is read against: the show's counts and cameras. */
export interface TrackSources {
    /** The count (beat ordinal) of a beat id; undefined when the show has no such beat. */
    countOfBeat(beatId: number): number | undefined;
    /** Show time of a count, in milliseconds. */
    countToMs(count: number): number;
    /** The venue the show is in now, or null before it is known. */
    currentVenue: string | null;
    /** Where a venue camera or saved view of the current venue is now, or null when it has none by that id. */
    livePose(camera: { kind: "kit" | "view"; id: string }): CameraPose | null;
    /** The rig text of one of the show's presets, if it has that preset and the preset names a rig. */
    presetRig(presetId: number): string | undefined;
}

function resolveRig(
    rig: string,
    settings: StoredRigSettings,
    sources: TrackSources,
    viaPreset = false,
): RigRef {
    const parsed = parseStoredRig(rig);
    if (!parsed) return FALLBACK_RIG;
    switch (parsed.kind) {
        case "builtin":
            return parsed;
        case "kit":
        case "view": {
            // A camera id means something only in the venue it came from
            const sameVenue =
                settings.venue === undefined ||
                settings.venue === sources.currentVenue;
            const pose =
                (sameVenue ? sources.livePose(parsed) : null) ?? settings.pose;
            return pose ? { kind: "pose", pose } : FALLBACK_RIG;
        }
        case "show": {
            // One level only: a preset's rig can't name another preset
            const presetRig = viaPreset
                ? undefined
                : sources.presetRig(parsed.presetId);
            return presetRig
                ? resolveRig(presetRig, settings, sources, true)
                : FALLBACK_RIG;
        }
    }
}

function coreSubject(shot: StoredCameraShot): CinemaSubject {
    return shot.subject.kind === "set"
        ? { kind: "set", marcherIds: [...shot.marcherIds] }
        : shot.subject;
}

/**
 * The stored track as the shots `cameraAt` plays, in order: by count, then
 * by id, so of two shots on one count the newer one wins. A shot's id is its
 * row id as text.
 *
 * A shot on a beat the show no longer has is left out. A rig that can't be
 * found plays from the pose stored with the shot, or else from the press box,
 * so every shot plays.
 */
export function cinemaShotsFromStored(
    shots: readonly StoredCameraShot[],
    sources: TrackSources,
): CinemaShot[] {
    const inCounts: CinemaShotInCounts[] = [];
    for (const shot of shots) {
        const startCount = sources.countOfBeat(shot.beatId);
        if (startCount === undefined) continue;
        const { side, yardLine, heightM, backM } = shot.rigSettings;
        inCounts.push({
            id: String(shot.id),
            startCount,
            ...(shot.transitionLength === null
                ? {}
                : { transitionCounts: shot.transitionLength }),
            rig: resolveRig(shot.rig, shot.rigSettings, sources),
            rigSettings: { side, yardLine, heightM, backM },
            // Locked off unless the shot asks to follow its subject
            locked: shot.rigSettings.follow !== true,
            subject: coreSubject(shot),
            tightness: shot.tightness,
            move: shot.move,
            moveSettings: shot.moveSettings,
            transition: shot.transition,
        });
    }
    inCounts.sort(
        (a, b) => a.startCount - b.startCount || Number(a.id) - Number(b.id),
    );
    return shotsFromCounts(inCounts, sources.countToMs);
}
