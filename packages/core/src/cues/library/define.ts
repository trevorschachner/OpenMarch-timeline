/**
 * How the built-in library writes its values, shared by `library.ts` and
 * the guard families' files beside this one.
 */
import type { CueType, CueValue, PerformerCarry } from "../types";

/** A value that is lasting unless its cue says otherwise. */
export const lasting = (
    id: string,
    type: CueType,
    name: string,
    label: string,
    fits: readonly PerformerCarry[],
    extra: Partial<CueValue> = {},
): CueValue => ({ id: `builtin:${id}`, type, name, label, fits, ...extra });

/** A Position value that changes over `transition` counts (1 is a snap). */
export const position = (
    id: string,
    name: string,
    label: string,
    fits: readonly PerformerCarry[],
    extra: Partial<CueValue> = {},
): CueValue =>
    lasting(id, "position", name, label, fits, {
        defaultTransition: 1,
        ...extra,
    });

/** A toss or spin: momentary only, for `length` counts unless its cue says. */
export const toss = (
    id: string,
    name: string,
    label: string,
    fits: readonly PerformerCarry[],
    length: number,
): CueValue =>
    lasting(id, "position", name, label, fits, {
        natural: "momentary",
        locked: true,
        defaultLength: length,
    });
