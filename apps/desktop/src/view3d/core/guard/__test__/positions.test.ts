// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    FOREARM,
    SHOULDER_L,
    SHOULDER_R,
    UPPER_ARM,
    hold,
} from "../../instruments/holds";
import type { Vec3 } from "../../instruments/mesh";
import type { MoveKey } from "../move";
import { poseOfKey, turnOfArm } from "../pose";
import {
    GUARD_FAMILIES,
    guardMoveOf,
    guardPositionOf,
    holdOf,
    type GuardFamilyId,
} from "../index";

const dist = (a: Vec3, b: Vec3) =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe("guard positions", () => {
    it("port arms is today's level pose", () => {
        expect(holdOf("rifle", "rifle.portArms")).toEqual(hold("rifle", "up"));
    });

    it("present stands the rifle up on the center line", () => {
        const h = holdOf("rifle", "rifle.present");
        expect(h.instrument.bellAxis[1]).toBeGreaterThan(0.95); // +Z of the piece points up
        expect(Math.abs(h.instrument.origin[0])).toBeLessThan(0.05);
        expect(h.left.wrist[1]).toBeGreaterThan(h.right.wrist[1]);
    });

    it("a position of another family falls back on the family's up", () => {
        expect(holdOf("flag", "rifle.present")).toEqual(hold("flag", "up"));
    });

    it("a hold state still names the family's table", () => {
        expect(holdOf("rifle", "carry")).toEqual(hold("rifle", "carry"));
        expect(holdOf("trumpet", "up")).toEqual(hold("trumpet", "up"));
    });

    it("names positions from cue values", () => {
        expect(guardPositionOf("builtin:rifle.present")).toBe("rifle.present");
        expect(guardPositionOf("builtin:horn.up")).toBeNull();
        expect(guardPositionOf("builtin:rifle.toss1")).toBeNull();
        expect(guardPositionOf(null)).toBeNull();
    });

    it("a value naming a key every object inherits is not a position", () => {
        expect(guardPositionOf("builtin:constructor.x")).toBeNull();
        expect(guardPositionOf("builtin:rifle.constructor")).toBeNull();
        expect(guardPositionOf("builtin:toString")).toBeNull();
        expect(holdOf("rifle", "rifle.constructor")).toEqual(
            hold("rifle", "up"),
        );
    });

    it("every hand of every guard position is within reach", () => {
        for (const id of Object.keys(GUARD_FAMILIES) as GuardFamilyId[]) {
            for (const [name, h] of Object.entries(
                GUARD_FAMILIES[id].positions,
            )) {
                const reach = UPPER_ARM + FOREARM + 1e-3;
                expect(
                    dist(h.right.wrist, SHOULDER_R),
                    `${name} right`,
                ).toBeLessThanOrEqual(reach);
                expect(
                    dist(h.left.wrist, SHOULDER_L),
                    `${name} left`,
                ).toBeLessThanOrEqual(reach);
            }
        }
    });

    it("each position's hold is its family's, named by its id", () => {
        for (const id of Object.keys(GUARD_FAMILIES) as GuardFamilyId[]) {
            const { positions, defaultPosition } = GUARD_FAMILIES[id];
            for (const [name, h] of Object.entries(positions)) {
                expect(name.startsWith(`${id}.`)).toBe(true);
                expect(h.family).toBe(id);
                // the default position is the family's "up" itself
                expect(h.state).toBe(name === defaultPosition ? "up" : name);
            }
        }
    });
});

describe("guard moves", () => {
    it("a toss or spin value names its move", () => {
        expect(guardMoveOf("builtin:rifle.toss1")).toBe(
            GUARD_FAMILIES.rifle.moves["rifle.toss1"],
        );
        expect(guardMoveOf("builtin:rifle.toss1")?.id).toBe("rifle.toss1");
        expect(guardMoveOf("builtin:flag.dropSpin")?.id).toBe("flag.dropSpin");
    });

    it("every move is filed under its own id and family", () => {
        for (const [family, { moves }] of Object.entries(GUARD_FAMILIES))
            for (const [id, move] of Object.entries(moves)) {
                expect(move.id).toBe(id);
                expect(move.family).toBe(family);
                expect(id.startsWith(`${family}.`)).toBe(true);
            }
    });

    it("a value with no move yet gives null", () => {
        expect(guardMoveOf("builtin:sabre.toss1")).toBeNull();
        expect(guardMoveOf("builtin:rifle.toss2")).toBeNull();
    });

    it("a position, another kind of value and nothing give null", () => {
        expect(guardMoveOf("builtin:rifle.present")).toBeNull();
        expect(guardMoveOf("rifle.toss1")).toBeNull();
        expect(guardMoveOf("builtin:trumpet.toss1")).toBeNull();
        expect(guardMoveOf("builtin:rifle.constructor")).toBeNull();
        expect(guardMoveOf("builtin:constructor.toss1")).toBeNull();
        expect(guardMoveOf("builtin:toss1")).toBeNull();
        expect(guardMoveOf("")).toBeNull();
        expect(guardMoveOf(null)).toBeNull();
    });
});

describe("how the registry's hands say their roll", () => {
    it("no position sets a roll a move can't blend from: use handTurn", () => {
        for (const [family, { positions }] of Object.entries(GUARD_FAMILIES))
            for (const [id, h] of [
                ["up", hold(family as GuardFamilyId, "up")] as const,
                ...Object.entries(positions),
            ])
                for (const side of ["right", "left"] as const) {
                    const arm = h[side];
                    const where = `${family} ${id}, ${side} arm`;
                    // these turn the upper arm off its bend plane, or mean
                    // nothing on a guard piece; a move blends hand turns only
                    expect(
                        arm.upperArm,
                        `${where}: upperArm isn't for guard positions; say the hand's roll with handTurn`,
                    ).toBeUndefined();
                    expect(
                        arm.halfTurn,
                        `${where}: halfTurn turns the upper arm too; use handTurn: 180`,
                    ).toBeUndefined();
                    expect(
                        arm.stick,
                        `${where}: stick isn't for guard positions`,
                    ).toBeUndefined();
                    // a palm more than a quarter turn from the bend plane
                    // makes the arm's own rule turn the upper arm over
                    if (arm.palm)
                        expect(
                            Math.abs(turnOfArm(side, arm)!),
                            `${where}: its palm is over a quarter turn from the bend plane's; use handTurn`,
                        ).toBeLessThan(85);
                }
    });

    it("no hand turns half a turn or more between two keys in a row that it is on the piece at", () => {
        // a turn goes straight from key to key, so half a turn apart is
        // the long way round: the hand would spin through the piece
        let pairs = 0;
        for (const { moves } of Object.values(GUARD_FAMILIES))
            for (const move of Object.values(moves)) {
                const runs: MoveKey[][] = [[...move.keys]];
                // the release and the catch are a toss's air apart: the hands let go between
                if (move.air) runs.push([move.air.catch]);
                for (const keys of runs)
                    for (let i = 1; i < keys.length; i++)
                        for (const side of ["right", "left"] as const) {
                            const [a, b] = [keys[i - 1], keys[i]];
                            if (!("on" in a[side] && "on" in b[side])) continue;
                            const turn = (k: MoveKey) =>
                                poseOfKey(k)[side].roll.handTurn ?? 0;
                            expect(
                                Math.abs(turn(b) - turn(a)),
                                `${move.id}: the ${side} hand between keys ${i - 1} and ${i}`,
                            ).toBeLessThan(180);
                            pairs++;
                        }
            }
        expect(pairs).toBeGreaterThan(4);
    });
});
