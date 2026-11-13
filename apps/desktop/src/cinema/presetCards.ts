/**
 * The shot palette's cards (Cinematics workspace): the built-in presets, then the show's own, and
 * what choosing one does to a shot.
 */
import { BUILTIN_PRESETS } from "@openmarch/core";
import {
    cameraShotValuesSchema,
    shotValuesOfBuiltinPreset,
    type CameraPresetJson,
    type CameraShotValues,
    type StoredCameraPreset,
    type StoredCameraShot,
} from "@/view3d/core/cameraTrack";
import type { Translate } from "./shotText";

/** What a drag from the palette carries: the card's key. */
export const PRESET_DRAG_TYPE = "application/x-openmarch-camera-preset";

export interface PresetCard {
    /** `builtin:<id>` or `show:<camera_presets.id>` */
    key: string;
    name: string;
    /** The parts of a shot the card sets; a part left out keeps the shot's own */
    preset: CameraPresetJson;
    /** One of the show's presets (it can be removed), by its id */
    showPresetId?: number;
}

/** The translation key of each built-in preset's name (core's `BUILTIN_PRESETS` ids). */
const BUILTIN_PRESET_KEYS: Record<string, string> = {
    box: "cinema.preset.box",
    yard25L: "cinema.preset.yard25L",
    yard25R: "cinema.preset.yard25R",
    topDown: "cinema.preset.topDown",
    endZone: "cinema.preset.endZone",
    lowSideline: "cinema.preset.lowSideline",
    closeUp: "cinema.preset.closeUp",
    follow: "cinema.preset.follow",
    craneOver: "cinema.preset.craneOver",
    cableCam: "cinema.preset.cableCam",
    pushIn: "cinema.preset.pushIn",
};

/** The cards in palette order: keys 1 to 9 choose the first nine. */
export function presetCards(
    showPresets: readonly StoredCameraPreset[],
    t: Translate,
): PresetCard[] {
    return [
        ...BUILTIN_PRESETS.map((preset) => ({
            key: `builtin:${preset.id}`,
            // A preset added to core without a name here shows core's English one
            name: BUILTIN_PRESET_KEYS[preset.id]
                ? t(BUILTIN_PRESET_KEYS[preset.id]!)
                : preset.label,
            preset: shotValuesOfBuiltinPreset(preset),
        })),
        ...showPresets.map((preset) => ({
            key: `show:${preset.id}`,
            name: preset.name,
            preset: preset.preset,
            showPresetId: preset.id,
        })),
    ];
}

/** What a new shot is where a card says nothing: the band from the press box. */
const BLANK_SHOT: CameraShotValues = cameraShotValuesSchema.parse({
    rig: "builtin:pressBox",
    subject: { kind: "band" },
    tightness: "medium",
    move: "hold",
    transition: "cut",
});

/**
 * The shot a card makes. On an existing shot it replaces how the camera works (rig, tightness,
 * move, transition) and keeps what the shot is about: its notes, and its subject unless that was
 * only the whole band, which a card's own subject (a close-up's center) replaces. A rig, move or
 * transition the card changes takes its settings with it.
 */
export function shotFromCard(
    card: PresetCard,
    current?: Pick<StoredCameraShot, keyof CameraShotValues | "marcherIds">,
): { values: CameraShotValues; marcherIds: number[] } {
    const base: CameraShotValues = current
        ? {
              rig: current.rig,
              rigSettings: current.rigSettings,
              subject: current.subject,
              tightness: current.tightness,
              move: current.move,
              moveSettings: current.moveSettings,
              transition: current.transition,
              transitionLength: current.transitionLength,
              notes: current.notes,
          }
        : BLANK_SHOT;
    const { preset } = card;
    const keepSubject =
        current !== undefined && current.subject.kind !== "band";
    const values: CameraShotValues = {
        ...base,
        ...preset,
        rigSettings: preset.rig ? (preset.rigSettings ?? {}) : base.rigSettings,
        moveSettings: preset.move
            ? (preset.moveSettings ?? {})
            : base.moveSettings,
        transitionLength: preset.transition
            ? (preset.transitionLength ?? null)
            : base.transitionLength,
        subject: keepSubject ? base.subject : (preset.subject ?? base.subject),
        notes: base.notes,
    };
    return {
        values,
        marcherIds:
            values.subject.kind === "set"
                ? [...(current?.marcherIds ?? [])]
                : [],
    };
}

/** A shot's camera work as a preset to save: everything but who it is about and its notes. */
export function presetOfShot(shot: CameraShotValues): CameraPresetJson {
    return {
        rig: shot.rig,
        rigSettings: shot.rigSettings,
        tightness: shot.tightness,
        move: shot.move,
        moveSettings: shot.moveSettings,
        transition: shot.transition,
        transitionLength: shot.transitionLength,
    };
}
