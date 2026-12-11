/**
 * The Horn/Equipment channel's bake rows for the window
 * (performer-behavior.md section 8.3): one hold row per hold a marcher can
 * play, and a transition row between two holds of one family. A hold is a
 * horn state or a guard position (`HoldRef`). The hold's arm pose is the
 * channel's default row, so the Feet clips bake once whatever the marchers
 * carry.
 *
 * A guard move (an event with `work`) has no row of its own yet: it plays
 * the hold row of the position underneath it (its `state`), as a value
 * without an animation does.
 */
import type * as THREE from "three";
import type { ArmHold, HornRowSpec } from "@/view3d/render/channelBake";
import type { ChannelPlay } from "@/view3d/render/channelState";
import { holdId, type HoldFamily } from "@/view3d/core/instruments/holds";
import { holdOf, type HoldRef } from "@/view3d/core/guard";
import type { HornEvent } from "@/view3d/core/marchers/hornChannel";
import { poseArms } from "./armPose";
import { gripMatrix } from "./instrumentGeometry";

/** The bake row of a hold (`holdId`). */
export const holdRowName = (holdId: string) => `hold:${holdId}`;

/** The bake row of the transition from one hold to another. */
export const transitionRowName = (
    family: HoldFamily,
    from: HoldRef,
    to: HoldRef,
) => `trans:${family}:${from}>${to}`;

/** The arm pose and right-hand grip of a hold, for the bake. */
export function armHold(
    skeleton: THREE.Skeleton,
    family: HoldFamily,
    state: HoldRef,
): ArmHold {
    const h = holdOf(family, state);
    const pose = poseArms(skeleton, h);
    return { local: pose.local, grip: gripMatrix(skeleton, pose, h) };
}

interface Rows {
    row: number;
    frames: number;
    counts: number;
}

/**
 * What the channel plays for `event`: its hold row looping, or its
 * transition row once, stretched from the event's start to its click. A
 * move plays the hold row of the position underneath it. Null when the row
 * isn't baked (yet): the bones then follow the Feet.
 */
export function hornPlay(
    event: HornEvent,
    family: HoldFamily,
    rows: Readonly<Record<string, Rows>>,
): ChannelPlay | null {
    if (!event.work && event.fromState !== null && event.to > event.from) {
        const r = rows[transitionRowName(family, event.fromState, event.state)];
        if (r) {
            const rate = r.counts / (event.to - event.from);
            return {
                row: r.row,
                frames: r.frames,
                counts: r.counts,
                phase: -event.from * rate,
                rate,
                once: true,
            };
        }
    }
    const r = rows[holdRowName(holdId(family, event.state))];
    if (!r) return null;
    return {
        row: r.row,
        frames: r.frames,
        counts: r.counts,
        phase: 0,
        rate: 1,
        once: false,
    };
}

/**
 * The rows `events` play: hold and transition row names, in `family`, or
 * in the family an event names (an Equipment cue's piece, `HeldHornEvent`).
 * An event in no family (empty hands) plays no row.
 */
export function hornRowsOf(
    events: readonly (HornEvent & { family?: HoldFamily | null })[],
    family: HoldFamily | null,
): string[] {
    const out = new Set<string>();
    for (const e of events) {
        const f = e.family !== undefined ? e.family : family;
        if (!f) continue;
        out.add(holdRowName(holdId(f, e.state)));
        if (!e.work && e.fromState !== null)
            out.add(transitionRowName(f, e.fromState, e.state));
    }
    return [...out];
}

/** A hold's name in a row name: a horn state ("up") or a guard position ("rifle.present"). */
const REF = "([a-z]+(?:\\.[A-Za-z0-9]+)?)";
const HOLD_ROW = new RegExp(`^hold:([A-Za-z]+):${REF}$`);
const TRANSITION_ROW = new RegExp(`^trans:([A-Za-z]+):${REF}>${REF}$`);

/** The bake spec of a hold or transition row named as above, or null for another name. */
export function hornRowSpec(
    name: string,
    skeleton: THREE.Skeleton,
): HornRowSpec | null {
    const hold = HOLD_ROW.exec(name);
    if (hold)
        return {
            name,
            from: armHold(skeleton, hold[1] as HoldFamily, hold[2] as HoldRef),
        };
    const tr = TRANSITION_ROW.exec(name);
    if (tr)
        return {
            name,
            from: armHold(skeleton, tr[1] as HoldFamily, tr[2] as HoldRef),
            to: armHold(skeleton, tr[1] as HoldFamily, tr[3] as HoldRef),
        };
    return null;
}
