/**
 * Where the selected shot's camera is, for the 2D field (Cinematics workspace): the stored track
 * placed on show time as the Director plays it, and one shot's own pose from it.
 */
import {
    shotPoseAt,
    type CameraPose,
    type CinemaContext,
    type CinemaShot,
} from "@openmarch/core";
import {
    cinemaShotsFromStored,
    type StoredCameraPreset,
    type StoredCameraShot,
} from "@/view3d/core/cameraTrack";
import type { SavedViewRig } from "@/hooks/useCinemaShow";

export interface EditorTrackInput {
    shots: readonly StoredCameraShot[];
    /** The show's beats; a beat's `index` is its count */
    beats: readonly { id: number; index: number }[];
    /** Show time of a count, in seconds */
    timeAtBeat(count: number): number;
    /** The venue the show is in, or null when it has none stored */
    venue: string | null;
    savedViews: readonly SavedViewRig[];
    presets: readonly StoredCameraPreset[];
}

/**
 * The stored track as the shots `cameraAt` plays, read in the editor. A venue's own cameras
 * aren't known here (the 3D View builds the venue), so a shot on one plays from the pose stored
 * with it.
 */
export function editorTrack(input: EditorTrackInput): CinemaShot[] {
    const countOfBeat = new Map(input.beats.map((b) => [b.id, b.index]));
    const rigOfPreset = new Map(input.presets.map((p) => [p.id, p.preset.rig]));
    return cinemaShotsFromStored(input.shots, {
        countOfBeat: (beatId) => countOfBeat.get(beatId),
        countToMs: (count) => input.timeAtBeat(count) * 1000,
        currentVenue: input.venue,
        livePose: ({ kind, id }) =>
            kind === "view"
                ? (input.savedViews.find((view) => view.id === id)?.pose ??
                  null)
                : null,
        presetRig: (presetId) => rigOfPreset.get(presetId),
    });
}

/**
 * The pose of shot `shotId` at show time `ms`, as the shot alone gives it (no transition from
 * the shot before). A time outside the shot reads as its nearest end, so a selected shot always
 * has a camera to draw. Null when the track has no such shot.
 */
export function selectedShotPose(
    track: readonly CinemaShot[],
    shotId: number,
    ms: number,
    ctx: CinemaContext,
): CameraPose | null {
    const index = track.findIndex((shot) => shot.id === String(shotId));
    const shot = track[index];
    if (!shot) return null;
    const endMs = track[index + 1]?.startMs ?? Infinity;
    const at = Math.min(
        Math.max(Number.isFinite(ms) ? ms : shot.startMs, shot.startMs),
        Number.isFinite(endMs) ? Math.max(endMs, shot.startMs) : Infinity,
    );
    return shotPoseAt(shot, at, endMs, ctx);
}
