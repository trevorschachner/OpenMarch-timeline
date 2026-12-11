/** The rifle's Position values: its positions, then its tosses and spins. */
import type { CueValue, PerformerCarry } from "../types";
import { position, toss } from "./define";

const RIFLE: readonly PerformerCarry[] = ["rifle"];

export const values: readonly CueValue[] = [
    position("rifle.portArms", "Port arms", "Port", RIFLE),
    position("rifle.present", "Present", "Pres", RIFLE),
    toss("rifle.dropSpin", "Rifle drop spin", "Drop", RIFLE, 2),
    toss("rifle.toss1", "Rifle single toss", "1x", RIFLE, 2),
    toss("rifle.toss2", "Rifle double toss", "2x", RIFLE, 2),
];
