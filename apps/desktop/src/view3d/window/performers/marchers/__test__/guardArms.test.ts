import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
    GUARD_FAMILIES,
    holdOf,
    type GuardFamily,
    type GuardFamilyId,
    type HoldRef,
} from "@/view3d/core/guard";
import { airBucket } from "@/view3d/core/guard/arc";
import {
    airCounts,
    moveSpan,
    playedLength,
    sampleChange,
    sampleMove,
} from "@/view3d/core/guard/sample";
import type { Hold } from "@/view3d/core/instruments/holds";
import { SAMPLES_PER_COUNT } from "@/view3d/render/bakeLayout";
import { ARM_BONES, poseArms } from "../armPose";

const root = path.resolve(__dirname, "../../../../assets/om-pose");

async function skeletonOf(): Promise<THREE.Skeleton> {
    const b = fs.readFileSync(path.join(root, "bodies/neutral-average.glb"));
    const ab = new ArrayBuffer(b.byteLength);
    new Uint8Array(ab).set(b);
    const body = await new GLTFLoader().parseAsync(ab, "");
    let mesh: THREE.SkinnedMesh | null = null;
    body.scene.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh)
            mesh = o as THREE.SkinnedMesh;
    });
    return (mesh! as THREE.SkinnedMesh).skeleton;
}

const DEG = 180 / Math.PI;
/**
 * The most an arm bone may turn between two baked samples, degrees. The
 * fastest honest turn today is a hand coming back to the flag's pole at
 * the end of a drop spin, 34. A bone whose roll jumps to the other way
 * round turns about 180, and the renderer, which blends neighboring
 * samples, draws the arm collapsed between them.
 */
const MAX_TURN = 40;

/** The largest turn of any arm bone between two samples of `holds` in a row, and where. */
function worstTurn(skeleton: THREE.Skeleton, holds: Hold[]) {
    let worst = { turn: 0, bone: "", sample: 0 };
    let before: Map<string, THREE.Quaternion> | null = null;
    holds.forEach((hold, i) => {
        const { local } = poseArms(skeleton, hold);
        if (before)
            for (const bone of ARM_BONES) {
                const turn = before.get(bone)!.angleTo(local.get(bone)!) * DEG;
                if (turn > worst.turn) worst = { turn, bone, sample: i };
            }
        before = local;
    });
    return worst;
}

describe("the arms through guard moves and changes of position", () => {
    it("never jump between baked samples", async () => {
        const skeleton = await skeletonOf();
        let runs = 0;
        for (const [family, { positions, moves }] of Object.entries(
            GUARD_FAMILIES,
        ) as [GuardFamilyId, GuardFamily][]) {
            const refs: HoldRef[] = [
                "up",
                ...(Object.keys(positions) as HoldRef[]),
            ];
            for (const move of Object.values(moves))
                for (const ref of refs)
                    for (const asked of [2, 3, 4]) {
                        const length = playedLength(move, asked);
                        const under = holdOf(family, ref);
                        const ctx = {
                            length,
                            airSeconds: airBucket(
                                airCounts(move, length) * 0.5,
                            ),
                            from: under,
                            to: under,
                        };
                        const { lead, total } = moveSpan(move, length);
                        const holds: Hold[] = [];
                        for (let i = 0; i <= total * SAMPLES_PER_COUNT; i++)
                            holds.push(
                                sampleMove(
                                    move,
                                    ctx,
                                    i / SAMPLES_PER_COUNT - lead,
                                ).hold,
                            );
                        const worst = worstTurn(skeleton, holds);
                        expect(
                            worst.turn,
                            `${move.id} over ${ref}, ${length} counts: ${worst.bone} at count ${(worst.sample / SAMPLES_PER_COUNT - lead).toFixed(2)}`,
                        ).toBeLessThan(MAX_TURN);
                        runs++;
                    }
            for (const from of refs)
                for (const to of refs) {
                    if (from === to) continue;
                    const [a, b] = [holdOf(family, from), holdOf(family, to)];
                    const holds: Hold[] = [];
                    for (let i = 0; i <= SAMPLES_PER_COUNT; i++)
                        holds.push(sampleChange(a, b, i / SAMPLES_PER_COUNT));
                    const worst = worstTurn(skeleton, holds);
                    expect(
                        worst.turn,
                        `${from} to ${to}: ${worst.bone} at ${(worst.sample / SAMPLES_PER_COUNT).toFixed(2)} of the way`,
                    ).toBeLessThan(MAX_TURN);
                    runs++;
                }
        }
        expect(runs).toBeGreaterThan(8);
    });
});
