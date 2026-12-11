import { describe, expect, it } from "vitest";
import { CUE_LIBRARY } from "../library";
import { values as flagValues } from "../library/guardFlag";
import { values as rifleValues } from "../library/guardRifle";
import { values as sabreValues } from "../library/guardSabre";

/** `CUE_LIBRARY`'s ids as they were before the guard values moved into one file per family. */
const IDS_BEFORE_SPLIT = [
    "builtin:equipment.flag",
    "builtin:equipment.swingFlag",
    "builtin:equipment.doubleSwingFlag",
    "builtin:equipment.rifle",
    "builtin:equipment.sabre",
    "builtin:equipment.trumpet",
    "builtin:equipment.mellophone",
    "builtin:equipment.baritone",
    "builtin:equipment.euphonium",
    "builtin:equipment.trombone",
    "builtin:equipment.bassTrombone",
    "builtin:equipment.tuba",
    "builtin:equipment.sousaphone",
    "builtin:equipment.piccolo",
    "builtin:equipment.flute",
    "builtin:equipment.clarinet",
    "builtin:equipment.bassClarinet",
    "builtin:equipment.sopranoSax",
    "builtin:equipment.altoSax",
    "builtin:equipment.tenorSax",
    "builtin:equipment.bariSax",
    "builtin:equipment.snare",
    "builtin:equipment.tenors",
    "builtin:equipment.bassDrum",
    "builtin:equipment.cymbals",
    "builtin:equipment.none",
    "builtin:equipment.usual",
    "builtin:equipment.winds",
    "builtin:equipment.battery",
    "builtin:horn.up",
    "builtin:horn.down",
    "builtin:horn.trail",
    "builtin:battery.playing",
    "builtin:battery.sticksIn",
    "builtin:battery.sticksDown",
    "builtin:flag.set",
    "builtin:flag.port",
    "builtin:flag.dropSpin",
    "builtin:flag.toss1",
    "builtin:rifle.portArms",
    "builtin:rifle.present",
    "builtin:rifle.dropSpin",
    "builtin:rifle.toss1",
    "builtin:rifle.toss2",
    "builtin:sabre.set",
    "builtin:sabre.toss1",
    "builtin:silk.plain",
    "builtin:look.band",
    "builtin:look.guard",
    "builtin:facing.front",
    "builtin:facing.back",
    "builtin:facing.side1",
    "builtin:facing.side2",
    "builtin:facing.turnLeft",
    "builtin:facing.turnRight",
    "builtin:facing.travel",
    "builtin:facing.angle",
    "builtin:facing.point",
    "builtin:posture.neutral",
    "builtin:posture.kneel",
    "builtin:visible.on",
    "builtin:visible.off",
];

describe("the cue library", () => {
    it("keeps the same ids in the same order", () => {
        expect(CUE_LIBRARY.map((v) => v.id)).toEqual(IDS_BEFORE_SPLIT);
    });

    it("takes each guard family's values from its own file", () => {
        for (const [family, values] of [
            ["flag", flagValues],
            ["rifle", rifleValues],
            ["sabre", sabreValues],
        ] as const) {
            expect(values.length).toBeGreaterThan(0);
            for (const v of values) {
                expect(v.id.startsWith(`builtin:${family}.`)).toBe(true);
                expect(v.fits).toEqual([family]);
                expect(CUE_LIBRARY).toContain(v);
            }
        }
    });
});
