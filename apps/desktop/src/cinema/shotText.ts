/**
 * What a camera shot says about itself, in words (Cinematics workspace): the names of its rig,
 * subject, move and transition, a block's one-line label, and the inspector's "why" line. Pure:
 * the caller gives the translate function and the show's names.
 */
import {
    BUILTIN_RIGS,
    DEFAULT_LEAD_MS,
    type BuiltinRigId,
    type MoveId,
    type Tightness,
    type TransitionId,
} from "@openmarch/core";
import {
    parseStoredRig,
    type CameraShotValues,
    type StoredRigSettings,
    type StoredSubject,
} from "@/view3d/core/cameraTrack";

/** Tolgee's `t`, as far as this file uses it. */
export type Translate = (
    key: string,
    params?: Record<string, string | number>,
) => string;

/** The show's names a shot's text needs. */
export interface ShotNames {
    /** How many performers the show has */
    marcherCount: number;
    /** A marcher's drill number ("T3"), or undefined when the show no longer has them */
    marcherLabel(marcherId: number): string | undefined;
    /** A tag's name, or undefined when the show no longer has it */
    tagName(tagId: number): string | undefined;
    /** How many performers a section or tag has */
    sectionCount(section: string): number;
    tagCount(tagId: number): number;
    /** A saved view's name in the current venue */
    savedViewName(id: string): string | undefined;
    /** One of the show's presets */
    presetName(presetId: number): string | undefined;
}

export const RIG_KEYS: Record<BuiltinRigId, string> = {
    pressBox: "cinema.rig.pressBox",
    yard25: "cinema.rig.yard25",
    topDown: "cinema.rig.topDown",
    endZone: "cinema.rig.endZone",
    lowSideline: "cinema.rig.lowSideline",
    frontRow: "cinema.rig.frontRow",
    aerial: "cinema.rig.aerial",
    closeUp: "cinema.rig.closeUp",
    follow: "cinema.rig.follow",
};

export const MOVE_KEYS: Record<MoveId, string> = {
    hold: "cinema.move.hold",
    pushIn: "cinema.move.pushIn",
    pullOut: "cinema.move.pullOut",
    boomUp: "cinema.move.boomUp",
    boomDown: "cinema.move.boomDown",
    track: "cinema.move.track",
    orbit: "cinema.move.orbit",
    craneOver: "cinema.move.craneOver",
    drift: "cinema.move.drift",
};

export const TRANSITION_KEYS: Record<TransitionId, string> = {
    cut: "cinema.transition.cut",
    smooth: "cinema.transition.smooth",
    whip: "cinema.transition.whip",
    craneThrough: "cinema.transition.craneThrough",
};

export const TIGHTNESS_KEYS: Record<Tightness, string> = {
    wide: "cinema.tightness.wide",
    medium: "cinema.tightness.medium",
    tight: "cinema.tightness.tight",
    closeUp: "cinema.tightness.closeUp",
};

/** Whether a built-in rig has a side 1 and a side 2 variant. */
export function rigHasSides(id: BuiltinRigId): boolean {
    const rig = BUILTIN_RIGS[id];
    return rig.kind === "endZone" || (rig.kind === "fixed" && rig.mirrorBySide);
}

/** A rig's name: "25 yard line, side 2", a saved view's name, "Venue camera". */
export function rigName(
    rigText: string,
    settings: StoredRigSettings,
    names: Pick<ShotNames, "savedViewName" | "presetName">,
    t: Translate,
): string {
    const rig = parseStoredRig(rigText);
    switch (rig?.kind) {
        case "builtin": {
            const name = t(RIG_KEYS[rig.id]);
            return rigHasSides(rig.id)
                ? t("cinema.rig.withSide", {
                      rig: name,
                      side: settings.side ?? 1,
                  })
                : name;
        }
        case "kit":
            return t("cinema.rig.venueCamera");
        case "view":
            return names.savedViewName(rig.id) ?? t("cinema.rig.savedView");
        case "show":
            return names.presetName(rig.presetId) ?? t("cinema.rig.pressBox");
        default:
            return t("cinema.rig.pressBox");
    }
}

/** Who a shot is about, by name: "Whole band", "Trumpet", "12 marchers", "T3". */
export function subjectName(
    subject: StoredSubject,
    marcherIds: readonly number[],
    names: Pick<ShotNames, "marcherLabel" | "tagName">,
    t: Translate,
): string {
    switch (subject.kind) {
        case "band":
            return t("cinema.subject.band");
        case "center":
            return t("cinema.subject.center");
        case "section":
            return subject.section;
        case "tag":
            return (
                names.tagName(subject.tagId) ?? t("cinema.subject.deletedTag")
            );
        case "set":
            return t("cinema.subject.set", { count: marcherIds.length });
        case "marcher":
            return (
                names.marcherLabel(subject.marcherId) ??
                t("cinema.subject.deletedMarcher")
            );
        case "region":
            return t("cinema.subject.region");
        case "spot":
            return t("cinema.subject.spot");
    }
}

/** How many performers the subject is, or null for one that isn't performers (a spot, a region). */
export function subjectCount(
    subject: StoredSubject,
    marcherIds: readonly number[],
    names: ShotNames,
): number | null {
    switch (subject.kind) {
        case "band":
        case "center":
            return names.marcherCount;
        case "section":
            return names.sectionCount(subject.section);
        case "tag":
            return names.tagCount(subject.tagId);
        case "set":
            return marcherIds.filter(
                (id) => names.marcherLabel(id) !== undefined,
            ).length;
        case "marcher":
            return names.marcherLabel(subject.marcherId) === undefined ? 0 : 1;
        default:
            return null;
    }
}

type LabelShot = Pick<
    CameraShotValues,
    "rig" | "rigSettings" | "subject" | "move"
> & { marcherIds: readonly number[] };

/** Whether the shot's camera keeps following its subject, rather than holding its first framing. */
export const shotFollows = (shot: Pick<CameraShotValues, "rigSettings">) =>
    shot.rigSettings.follow === true;

/**
 * A clip's words, as an editor's clip reads: the camera angle is its name, and who it is about
 * (with its move, when it has one) the line under it.
 */
export function clipText(
    shot: LabelShot,
    names: ShotNames,
    t: Translate,
): { angle: string; detail: string } {
    const subject = subjectName(shot.subject, shot.marcherIds, names, t);
    return {
        angle: rigName(shot.rig, shot.rigSettings, names, t),
        detail:
            shot.move === "hold"
                ? subject
                : t("cinema.clip.detailWithMove", {
                      subject,
                      move: t(MOVE_KEYS[shot.move]),
                  }),
    };
}

/** A clip in one line, for a tooltip or a screen reader: "Press box · Whole band". */
export function blockLabel(
    shot: LabelShot,
    names: ShotNames,
    t: Translate,
): string {
    const { angle, detail } = clipText(shot, names, t);
    return t("cinema.clip.label", { angle, detail });
}

/** Counts to one decimal, without a trailing ".0". */
const roundCounts = (counts: number) => Math.round(counts * 10) / 10;

/**
 * The inspector's "why" line: what the camera is doing, in a line. A locked-off shot says the
 * count its framing was taken at ("25 yard line, side 1 · locked on Whole band at count 16"); a
 * following one says how far ahead it leads.
 *
 * @param startCount - the count the shot starts on, or undefined when its beat is gone
 * @param msPerCount - how long a count lasts where the shot starts, for the lead in counts
 */
export function whyLine(
    shot: LabelShot,
    names: ShotNames,
    startCount: number | undefined,
    msPerCount: number,
    t: Translate,
): string {
    const name = subjectName(shot.subject, shot.marcherIds, names, t);
    const who =
        subjectCount(shot.subject, shot.marcherIds, names) === 0
            ? t("cinema.why.nobody", { subject: name })
            : name;
    const rig = rigName(shot.rig, shot.rigSettings, names, t);
    const line = shotFollows(shot)
        ? t("cinema.why.following", {
              rig,
              who,
              lead:
                  msPerCount > 0
                      ? roundCounts(DEFAULT_LEAD_MS / msPerCount)
                      : 0,
          })
        : startCount === undefined
          ? t("cinema.why.lockedNoCount", { rig, who })
          : t("cinema.why.locked", { rig, who, count: startCount });
    return shot.move === "hold"
        ? line
        : t("cinema.why.withMove", { line, move: t(MOVE_KEYS[shot.move]) });
}
