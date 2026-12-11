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
