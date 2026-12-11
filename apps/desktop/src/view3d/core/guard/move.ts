/**
 * A guard move as plain data: keyed poses of the piece and both hands, in
 * counts. Types only; the sampler that plays them comes later. Body space,
 * meters, as in `holds.ts`. Pure: no three.js.
 */
import type { Hold } from "../instruments/holds";
import type { Vec3 } from "../instruments/mesh";

/** A guard family. Defined here and re-exported from `index.ts` to avoid an import cycle. */
export type GuardFamilyId = "flag" | "rifle" | "sabre";
/** The plane a piece turns in while it is in the air. */
export type Plane = "toaster" | "parallel" | "45";
/** A hand on the piece (meters along the piece's +Z from its origin) or free in body space. */
export type HandKey =
    | { on: number; out?: Vec3; palm?: Vec3 }
    | { wrist: Vec3; fingers: Vec3; out?: Vec3 };
export interface MoveKey {
    /** Counts from the move's first click (negative: the prep). */
    at: number;
    /** The piece's frame, as Hold["instrument"]. */
    piece: Hold["instrument"];
    right: HandKey;
    left: HandKey;
    head?: Hold["head"];
}
export interface GuardMove {
    id: string;
    family: GuardFamilyId;
    kind: "toss" | "spin";
    /** Counts of prep before the first click. */
    lead: number;
    /** toss: keys from -lead to 0 (the release). spin: one loop's keys from 0 to `loop`. */
    keys: readonly MoveKey[];
    /** spin only: counts per loop. */
    loop?: number;
    /** toss only */
    air?: {
        turns: number;
        plane: Plane;
        balance: number;
        catchEarly: 0 | 0.5;
        minLength: number;
        catch: MoveKey;
        ready: { right: HandKey; left: HandKey; head?: Hold["head"] };
    };
}
