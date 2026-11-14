/**
 * Adding to the camera track the way an editor does (Cinematics workspace): a new clip at a
 * count, and a clip split in two at the playhead. Pure: what would be written, or why nothing is.
 *
 * Beats here are spec beats (the timeline's counts).
 */
import type {
    CameraShotValues,
    StoredCameraShot,
} from "@/view3d/core/cameraTrack";
import { shotFromCard, type PresetCard } from "./presetCards";
import { blockAt, type LaneBlock } from "./lane/laneMath";

export type ShotPlan =
    /** A shot to put on `beat` */
    | {
          kind: "add";
          beat: number;
          values: CameraShotValues;
          marcherIds: number[];
      }
    /** A shot already starts on that count: it is selected, nothing is written */
    | { kind: "exists"; shotId: number }
    /** No shot plays there to split */
    | { kind: "nothing" };

const valuesOf = (shot: StoredCameraShot): CameraShotValues => ({
    rig: shot.rig,
    rigSettings: shot.rigSettings,
    subject: shot.subject,
    tightness: shot.tightness,
    move: shot.move,
    moveSettings: shot.moveSettings,
    transition: shot.transition,
    transitionLength: shot.transitionLength,
    notes: shot.notes,
});

const sameAngle = (
    a: Pick<CameraShotValues, "rig" | "rigSettings">,
    card: PresetCard,
) =>
    card.preset.rig === a.rig &&
    (card.preset.rigSettings?.side ?? 1) === (a.rigSettings.side ?? 1);

/**
 * A new shot at `beat`. It is a still angle that cuts in: the first palette angle the track
 * doesn't use yet, or failing that one that isn't the angle of the clip it cuts into (so the cut
 * shows), about the same subject as that clip.
 * A count that already starts a shot gets no second one.
 */
export function planAdd(
    blocks: readonly LaneBlock[],
    shots: ReadonlyMap<number, StoredCameraShot>,
    beat: number,
    cards: readonly PresetCard[],
): ShotPlan {
    const taken = blocks.find((block) => block.start === beat);
    if (taken) return { kind: "exists", shotId: taken.shotId };
    const under = blockAt(blocks, beat);
    const current = under ? shots.get(under.shotId) : undefined;
    const angles = cards.filter((card) => card.kind === "angle");
    const onTrack = [...shots.values()];
    const card =
        // An angle the track doesn't have yet, so new clips aren't the same two taking turns
        angles.find(
            (angle) => !onTrack.some((shot) => sameAngle(shot, angle)),
        ) ??
        angles.find((angle) => !current || !sameAngle(current, angle)) ??
        angles[0] ??
        cards[0];
    if (!card) return { kind: "nothing" };
    const { values } = shotFromCard(card);
    // The new angle is of who the clip under it was about
    const keepSubject = current && current.subject.kind !== "band";
    return {
        kind: "add",
        beat,
        values: keepSubject ? { ...values, subject: current.subject } : values,
        marcherIds:
            keepSubject && current.subject.kind === "set"
                ? [...current.marcherIds]
                : [],
    };
}

/**
 * The clip playing at `beat` cut in two there: a second shot with the same angle, subject and
 * camera work, arriving with a hard cut, ready to be given another angle. Nothing when no clip has
 * started by then, and no second shot on a count that already starts one.
 */
export function planSplit(
    blocks: readonly LaneBlock[],
    shots: ReadonlyMap<number, StoredCameraShot>,
    beat: number,
): ShotPlan {
    const taken = blocks.find((block) => block.start === beat);
    if (taken) return { kind: "exists", shotId: taken.shotId };
    const under = blocks.findLast((block) => block.start < beat);
    const current = under ? shots.get(under.shotId) : undefined;
    if (!under || !current || beat >= under.end) return { kind: "nothing" };
    return {
        kind: "add",
        beat,
        values: {
            ...valuesOf(current),
            transition: "cut",
            transitionLength: null,
            notes: null,
        },
        marcherIds: [...current.marcherIds],
    };
}
