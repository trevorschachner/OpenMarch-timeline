/** The sabre's Position values: its positions, then its tosses and spins. */
import type { CueValue, PerformerCarry } from "../types";
import { position, toss } from "./define";

const SABRE: readonly PerformerCarry[] = ["sabre"];

export const values: readonly CueValue[] = [
    position("sabre.set", "Sabre set", "Set", SABRE),
    toss("sabre.toss1", "Sabre single toss", "1x", SABRE, 2),
];
