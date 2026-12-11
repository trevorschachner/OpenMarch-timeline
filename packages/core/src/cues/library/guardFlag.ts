/** The flag's Position values: its positions, then its tosses and spins. */
import type { CueValue, PerformerCarry } from "../types";
import { position, toss } from "./define";

const FLAG: readonly PerformerCarry[] = ["flag"];

export const values: readonly CueValue[] = [
    position("flag.set", "Flag set", "Set", FLAG),
    position("flag.port", "Flag port", "Port", FLAG),
    toss("flag.dropSpin", "Flag drop spin", "Drop", FLAG, 2),
    toss("flag.toss1", "Flag single toss", "1x", FLAG, 2),
];
