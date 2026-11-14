import type { CinemaShot } from "./types";

/**
 * The built-in shots: named combinations of a rig, a subject, a tightness, a
 * move and a transition. The subject is a starting point; the director swaps
 * in who the shot is about.
 *
 * They cut like an editor's clips: every one is locked off (its framing is
 * held from its first count) and arrives with a hard cut. The angles hold
 * still; the three moves at the end are the same, with a move over the held
 * framing.
 */

export interface CinemaPreset {
    id: string;
    /** The English name. The app shows its own translated name by id. */
    label: string;
    /** A camera angle that holds still, or an angle with a camera move */
    kind: "angle" | "move";
    shot: Pick<
        CinemaShot,
        "rig" | "subject" | "tightness" | "move" | "transition" | "locked"
    > &
        Partial<Pick<CinemaShot, "rigSettings" | "moveSettings">>;
}

/** In menu order. */
export const BUILTIN_PRESETS: readonly CinemaPreset[] = [
    {
        id: "box",
        label: "Press box",
        kind: "angle",
        shot: {
            rig: { kind: "builtin", id: "pressBox" },
            subject: { kind: "band" },
            tightness: "medium",
            move: "hold",
            transition: "cut",
            locked: true,
        },
    },
    {
        id: "yard25L",
        label: "25 yard line, side 1",
        kind: "angle",
        shot: {
            rig: { kind: "builtin", id: "yard25" },
            rigSettings: { side: 1 },
            subject: { kind: "band" },
            tightness: "medium",
            move: "hold",
            transition: "cut",
            locked: true,
        },
    },
    {
        id: "yard25R",
        label: "25 yard line, side 2",
        kind: "angle",
        shot: {
            rig: { kind: "builtin", id: "yard25" },
            rigSettings: { side: 2 },
            subject: { kind: "band" },
            tightness: "medium",
            move: "hold",
            transition: "cut",
            locked: true,
        },
    },
    {
        id: "topDown",
        label: "Top down",
        kind: "angle",
        shot: {
            rig: { kind: "builtin", id: "topDown" },
            subject: { kind: "band" },
            tightness: "medium",
            move: "hold",
            transition: "cut",
            locked: true,
        },
    },
    {
        id: "endZone",
        label: "End zone",
        kind: "angle",
        shot: {
            rig: { kind: "builtin", id: "endZone" },
            subject: { kind: "band" },
            tightness: "medium",
            move: "hold",
            transition: "cut",
            locked: true,
        },
    },
    {
        id: "lowSideline",
        label: "Low sideline",
        kind: "angle",
        shot: {
            rig: { kind: "builtin", id: "lowSideline" },
            subject: { kind: "band" },
            tightness: "medium",
            move: "hold",
            transition: "cut",
            locked: true,
        },
    },
    {
        id: "closeUp",
        label: "Close-up",
        kind: "angle",
        shot: {
            rig: { kind: "builtin", id: "closeUp" },
            subject: { kind: "center" },
            tightness: "closeUp",
            move: "hold",
            transition: "cut",
            locked: true,
        },
    },
    {
        id: "follow",
        label: "High angle",
        kind: "angle",
        shot: {
            rig: { kind: "builtin", id: "follow" },
            subject: { kind: "center" },
            tightness: "medium",
            move: "hold",
            transition: "cut",
            locked: true,
        },
    },
    {
        id: "craneOver",
        label: "Crane over",
        kind: "move",
        shot: {
            rig: { kind: "builtin", id: "yard25" },
            subject: { kind: "band" },
            tightness: "medium",
            move: "craneOver",
            transition: "cut",
            locked: true,
        },
    },
    {
        id: "cableCam",
        label: "Cable cam",
        kind: "move",
        shot: {
            rig: { kind: "builtin", id: "lowSideline" },
            // Starts on the side 1 30 and runs 40 m to the side 2 35.
            rigSettings: { yardLine: 30, heightM: 5 },
            subject: { kind: "band" },
            tightness: "medium",
            move: "track",
            moveSettings: { meters: 40 },
            transition: "cut",
            locked: true,
        },
    },
    {
        id: "pushIn",
        label: "Push in",
        kind: "move",
        shot: {
            rig: { kind: "builtin", id: "pressBox" },
            subject: { kind: "band" },
            tightness: "medium",
            move: "pushIn",
            transition: "cut",
            locked: true,
        },
    },
];
