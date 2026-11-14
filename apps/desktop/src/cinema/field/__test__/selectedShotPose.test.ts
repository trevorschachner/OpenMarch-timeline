// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { CinemaContext } from "@openmarch/core";
import {
    cameraShotValuesSchema,
    type StoredCameraShot,
} from "@/view3d/core/cameraTrack";
import { editorTrack, selectedShotPose } from "../selectedShotPose";

const stored = (
    id: number,
    beatId: number,
    values: Record<string, unknown> = {},
): StoredCameraShot => ({
    id,
    beatId,
    marcherIds: [],
    ...cameraShotValuesSchema.parse({
        rig: "builtin:pressBox",
        subject: { kind: "band" },
        tightness: "medium",
        move: "hold",
        transition: "cut",
        ...values,
    }),
});

const beats = Array.from({ length: 65 }, (_, index) => ({
    id: 100 + index,
    index,
}));

const input = (shots: StoredCameraShot[]) => ({
    shots,
    beats,
    timeAtBeat: (count: number) => count * 0.5,
    venue: "hs",
    savedViews: [
        {
            id: "v1",
            name: "Drum major",
            pose: {
                position: [1, 2, 3] as [number, number, number],
                target: [0, 0, -20] as [number, number, number],
                fovDeg: 30,
            },
            venue: "hs",
        },
    ],
    presets: [],
});

/** The band walks toward side 2: one marcher at x = seconds */
const ctx: CinemaContext = {
    footprint: {
        minX: -48,
        maxX: 48,
        minZ: -49,
        maxZ: 0,
    } as CinemaContext["footprint"],
    stepMeters: 0.5715,
    aspect: 16 / 9,
    subjectPoints: (_subject, ms) => [{ x: ms / 1000, z: -20 }],
};

describe("editorTrack", () => {
    it("places stored shots on show time, in order", () => {
        const track = editorTrack(
            input([stored(2, 132), stored(1, 108, { move: "pushIn" })]),
        );
        expect(track.map((shot) => [shot.id, shot.startMs])).toEqual([
            ["1", 4000],
            ["2", 16000],
        ]);
    });

    it("plays a saved view from where it is now, and a venue camera from its stored pose", () => {
        const pose = {
            position: [9, 9, 9],
            target: [0, 0, 0],
            fovDeg: 20,
        };
        const [view, kit, lost] = editorTrack(
            input([
                stored(1, 100, {
                    rig: "view:v1",
                    rigSettings: { venue: "hs" },
                }),
                stored(2, 110, { rig: "kit:pressBox", rigSettings: { pose } }),
                stored(3, 120, { rig: "kit:pressBox" }),
            ]),
        );
        expect(view!.rig).toMatchObject({
            kind: "pose",
            pose: { position: [1, 2, 3] },
        });
        expect(kit!.rig).toEqual({ kind: "pose", pose });
        // Nothing stored: the press box
        expect(lost!.rig).toEqual({ kind: "builtin", id: "pressBox" });
    });
});

describe("selectedShotPose", () => {
    const following = { rig: "builtin:follow", rigSettings: { follow: true } };
    const track = editorTrack(
        input([stored(1, 108, following), stored(2, 132, following)]),
    );

    it("is null for a shot the track doesn't have", () => {
        expect(selectedShotPose(track, 9, 5000, ctx)).toBeNull();
        expect(selectedShotPose([], 1, 5000, ctx)).toBeNull();
    });

    it("follows the subject through the shot", () => {
        const early = selectedShotPose(track, 1, 5000, ctx)!;
        const late = selectedShotPose(track, 1, 12000, ctx)!;
        expect(late.target[0]).toBeGreaterThan(early.target[0] + 5);
    });

    it("holds a locked-off shot where it framed its subject at its start", () => {
        const locked = editorTrack(
            input([stored(1, 108, { rig: "builtin:follow" }), stored(2, 132)]),
        );
        expect(locked[0]!.locked).toBe(true);
        expect(selectedShotPose(locked, 1, 12000, ctx)).toEqual(
            selectedShotPose(locked, 1, 4000, ctx),
        );
    });

    it("reads a time outside the shot as its nearest end", () => {
        expect(selectedShotPose(track, 1, 0, ctx)).toEqual(
            selectedShotPose(track, 1, 4000, ctx),
        );
        expect(selectedShotPose(track, 1, 60000, ctx)).toEqual(
            selectedShotPose(track, 1, 16000, ctx),
        );
        expect(selectedShotPose(track, 1, Number.NaN, ctx)).toEqual(
            selectedShotPose(track, 1, 4000, ctx),
        );
    });

    it("gives a pose with real numbers when nobody is the subject", () => {
        const empty = { ...ctx, subjectPoints: () => [] };
        const pose = selectedShotPose(track, 2, 20000, empty)!;
        for (const n of [...pose.position, ...pose.target, pose.fovDeg])
            expect(Number.isFinite(n)).toBe(true);
    });
});
