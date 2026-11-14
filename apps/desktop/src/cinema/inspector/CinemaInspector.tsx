/**
 * The Cinematics inspector: the one shot being edited. Its header says which shot it is, its
 * fields are the shot's four choices (subject, rig, move, transition) with tightness and notes,
 * and the "why" line under them says in a sentence what the camera is doing. With no shot
 * selected it says how to get one. The shot palette and the 3D View's safe frame sit under it.
 */
import { useEffect, useMemo, useState } from "react";
import { useTranslate } from "@tolgee/react";
import {
    FilmSlateIcon,
    PlusIcon,
    SelectionAllIcon,
    TrashIcon,
} from "@phosphor-icons/react";
import {
    BUILTIN_RIGS,
    MOVE_DEFAULTS,
    type BuiltinRigId,
    type MoveId,
    type Tightness,
    type TransitionId,
} from "@openmarch/core";
import {
    Button,
    Input,
    SegmentedTextSwitch,
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTriggerButton,
    Switch,
    TextArea,
} from "@openmarch/ui";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useCinemaShow, type SavedViewRig } from "@/hooks/useCinemaShow";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { isPerformer } from "@/global/classes/Marcher";
import {
    useCinematicsModeStore,
    type SafeFrame,
} from "@/stores/CinematicsModeStore";
import {
    formatStoredRig,
    parseStoredRig,
    type StoredCameraShot,
    type StoredRigSettings,
    type StoredSubject,
} from "@/view3d/core/cameraTrack";
import {
    blockLabel,
    MOVE_KEYS,
    RIG_KEYS,
    rigHasSides,
    rigName,
    shotFollows,
    subjectName,
    TIGHTNESS_KEYS,
    TRANSITION_KEYS,
    whyLine,
    type Translate,
} from "../shotText";
import { useCameraTrackEdits } from "../useCameraTrackEdits";
import { useChooseCard } from "../useChooseCard";
import { useShotCommands } from "../useShotCommands";
import { ShotPalette } from "./ShotPalette";

/**
 * The UI package's buttons and select triggers lose their text size when given a class
 * (tailwind-merge reads `text-body` and `text-text` as the same kind), so it is said again in a
 * form it keeps.
 */
const BODY_TEXT = "text-(length:--text-body)";
const TRIGGER_CLASS = `h-28 w-full min-w-0 px-8 [&>span]:truncate ${BODY_TEXT}`;
const TIGHTNESS_OPTIONS = Object.keys(TIGHTNESS_KEYS) as Tightness[];
const MOVES = Object.keys(MOVE_DEFAULTS) as MoveId[];
const TRANSITIONS = Object.keys(TRANSITION_KEYS) as TransitionId[];
const RIG_IDS = Object.keys(BUILTIN_RIGS) as BuiltinRigId[];
const SAFE_FRAMES: SafeFrame[] = ["off", "16:9", "2.39:1"];

/** A subject as the picker's value; a subject the picker can't make reads as "current". */
const subjectValue = (subject: StoredSubject): string => {
    switch (subject.kind) {
        case "band":
        case "center":
            return subject.kind;
        case "section":
            return `section:${subject.section}`;
        case "tag":
            return `tag:${subject.tagId}`;
        default:
            return "current";
    }
};

const subjectOfValue = (value: string): StoredSubject | null => {
    if (value === "band" || value === "center") return { kind: value };
    if (value.startsWith("section:"))
        return { kind: "section", section: value.slice("section:".length) };
    if (value.startsWith("tag:"))
        return { kind: "tag", tagId: Number(value.slice("tag:".length)) };
    return null;
};

function Field({
    label,
    children,
}: {
    label: string;
    children: React.ReactNode;
}) {
    return (
        <div className="flex flex-col gap-4">
            <span className="text-sub text-text-subtitle">{label}</span>
            {children}
        </div>
    );
}

/** The rig a picker value names, with the settings it starts from. */
function rigChoice(
    value: string,
    shot: StoredCameraShot,
    savedViews: readonly SavedViewRig[],
): { rig: string; rigSettings: StoredRigSettings } {
    const rig = parseStoredRig(value);
    // Whether the camera follows is the shot's choice, whatever rig it is on
    const follow = shot.rigSettings.follow ? { follow: true } : {};
    if (rig?.kind === "view") {
        const view = savedViews.find((v) => v.id === rig.id);
        return {
            rig: value,
            rigSettings: view
                ? { pose: view.pose, venue: view.venue, ...follow }
                : follow,
        };
    }
    if (rig?.kind === "builtin" && rigHasSides(rig.id))
        return {
            rig: value,
            rigSettings: { side: shot.rigSettings.side ?? 1, ...follow },
        };
    return { rig: value, rigSettings: follow };
}

function ShotFields({
    shot,
    index,
    total,
}: {
    shot: StoredCameraShot;
    index: number;
    total: number;
}) {
    const { t: translate } = useTranslate();
    const t = translate as Translate;
    const { names, sections, tags, presets, savedViews } = useCinemaShow();
    const { beats, countGrid } = useTimingObjects();
    const { selectedMarchers } = useSelectedMarchers()!;
    const edits = useCameraTrackEdits();
    const [notes, setNotes] = useState(shot.notes ?? "");
    const [length, setLength] = useState(
        shot.transitionLength === null ? "" : String(shot.transitionLength),
    );
    useEffect(() => setNotes(shot.notes ?? ""), [shot.id, shot.notes]);
    useEffect(
        () =>
            setLength(
                shot.transitionLength === null
                    ? ""
                    : String(shot.transitionLength),
            ),
        [shot.id, shot.transitionLength],
    );

    const startCount = beats.find((beat) => beat.id === shot.beatId)?.index;
    const set = (values: Parameters<typeof edits.update>[0]["values"]) =>
        edits.update({ id: shot.id, values });
    const picked = selectedMarchers.filter(isPerformer);
    const parsedRig = parseStoredRig(shot.rig);
    const rigKnown =
        parsedRig?.kind === "builtin" ||
        (parsedRig?.kind === "view" &&
            savedViews.some((v) => v.id === parsedRig.id)) ||
        (parsedRig?.kind === "show" &&
            presets.some((p) => p.id === parsedRig.presetId));
    const presetRigs = presets.filter((preset) => preset.preset.rig);
    const hasSides = parsedRig?.kind === "builtin" && rigHasSides(parsedRig.id);

    const commitLength = () => {
        const counts = Math.round(Number(length));
        const next = length.trim() === "" || !(counts >= 1) ? null : counts;
        setLength(next === null ? "" : String(next));
        if (next !== shot.transitionLength) set({ transitionLength: next });
    };

    return (
        <div className="flex flex-col gap-12" data-testid="shot-fields">
            <header className="flex items-start justify-between gap-8">
                <div className="flex min-w-0 flex-col gap-2">
                    <span
                        className="text-sub text-text-subtitle"
                        data-testid="shot-position"
                    >
                        {startCount === undefined
                            ? t("cinema.inspector.shotOf", {
                                  index: index + 1,
                                  total,
                              })
                            : t("cinema.inspector.shotOfAt", {
                                  index: index + 1,
                                  total,
                                  count: startCount,
                              })}
                    </span>
                    <h3
                        className="text-body text-text truncate"
                        data-testid="shot-title"
                    >
                        {blockLabel(shot, names, t)}
                    </h3>
                </div>
                <Button
                    variant="ghost"
                    size="compact"
                    content="icon"
                    data-testid="delete-shot"
                    aria-label={t("cinema.inspector.deleteShot")}
                    title={t("cinema.inspector.deleteShot")}
                    onClick={() => edits.removeShots([shot.id])}
                >
                    <TrashIcon size={16} />
                </Button>
            </header>

            <p
                data-testid="shot-why"
                className="text-sub text-text rounded-6 border-stroke bg-fg-2 border px-8 py-6"
            >
                {whyLine(
                    shot,
                    names,
                    startCount,
                    startCount === undefined
                        ? 0
                        : countGrid.durationAt(startCount) * 1000,
                    t,
                )}
            </p>

            <Field label={t("cinema.inspector.subject")}>
                <Select
                    value={subjectValue(shot.subject)}
                    onValueChange={(value) => {
                        const subject = subjectOfValue(value);
                        if (subject) set({ subject });
                    }}
                >
                    <SelectTriggerButton
                        label={t("cinema.inspector.subject")}
                        className={TRIGGER_CLASS}
                        data-testid="subject-select"
                    />
                    <SelectContent>
                        {subjectValue(shot.subject) === "current" && (
                            <SelectItem value="current">
                                {subjectName(
                                    shot.subject,
                                    shot.marcherIds,
                                    names,
                                    t,
                                )}
                            </SelectItem>
                        )}
                        <SelectItem value="band">
                            {t("cinema.subject.band")}
                        </SelectItem>
                        <SelectItem value="center">
                            {t("cinema.subject.center")}
                        </SelectItem>
                        {sections.length > 0 && (
                            <SelectGroup>
                                <SelectLabel>
                                    {t("cinema.inspector.sections")}
                                </SelectLabel>
                                {sections.map((section) => (
                                    <SelectItem
                                        key={section}
                                        value={`section:${section}`}
                                    >
                                        {section}
                                    </SelectItem>
                                ))}
                            </SelectGroup>
                        )}
                        {tags.length > 0 && (
                            <SelectGroup>
                                <SelectLabel>
                                    {t("cinema.inspector.tags")}
                                </SelectLabel>
                                {tags.map((tag) => (
                                    <SelectItem
                                        key={tag.id}
                                        value={`tag:${tag.id}`}
                                    >
                                        {tag.name}
                                    </SelectItem>
                                ))}
                            </SelectGroup>
                        )}
                    </SelectContent>
                </Select>
                <Button
                    variant="secondary"
                    size="compact"
                    data-testid="use-field-selection"
                    disabled={picked.length === 0}
                    title={
                        picked.length === 0
                            ? t("cinema.inspector.useSelectionNone")
                            : undefined
                    }
                    className={`w-full ${BODY_TEXT}`}
                    onClick={() =>
                        edits.update(
                            picked.length === 1
                                ? {
                                      id: shot.id,
                                      values: {
                                          subject: {
                                              kind: "marcher",
                                              marcherId: picked[0]!.id,
                                          },
                                      },
                                  }
                                : {
                                      id: shot.id,
                                      values: { subject: { kind: "set" } },
                                      marcherIds: picked.map((m) => m.id),
                                  },
                        )
                    }
                >
                    <SelectionAllIcon size={14} />
                    {t("cinema.inspector.useSelection", {
                        count: picked.length,
                    })}
                </Button>
            </Field>

            <Field label={t("cinema.inspector.rig")}>
                <Select
                    value={shot.rig}
                    onValueChange={(value) =>
                        set(rigChoice(value, shot, savedViews))
                    }
                >
                    <SelectTriggerButton
                        label={t("cinema.inspector.rig")}
                        className={TRIGGER_CLASS}
                        data-testid="rig-select"
                    />
                    <SelectContent>
                        <SelectGroup>
                            <SelectLabel>
                                {t("cinema.inspector.rigBroadcast")}
                            </SelectLabel>
                            {RIG_IDS.map((id) => (
                                <SelectItem
                                    key={id}
                                    value={formatStoredRig({
                                        kind: "builtin",
                                        id,
                                    })}
                                >
                                    {t(RIG_KEYS[id])}
                                </SelectItem>
                            ))}
                        </SelectGroup>
                        {parsedRig?.kind === "kit" && (
                            <SelectGroup>
                                <SelectLabel>
                                    {t("cinema.inspector.rigVenue")}
                                </SelectLabel>
                                <SelectItem value={shot.rig}>
                                    {t("cinema.rig.venueCamera")}
                                </SelectItem>
                            </SelectGroup>
                        )}
                        {(savedViews.length > 0 ||
                            presetRigs.length > 0 ||
                            (!rigKnown && parsedRig?.kind !== "kit")) && (
                            <SelectGroup>
                                <SelectLabel>
                                    {t("cinema.inspector.rigMine")}
                                </SelectLabel>
                                {!rigKnown && parsedRig?.kind !== "kit" && (
                                    <SelectItem value={shot.rig}>
                                        {t("cinema.rig.missing")}
                                    </SelectItem>
                                )}
                                {savedViews.map((view) => (
                                    <SelectItem
                                        key={view.id}
                                        value={formatStoredRig({
                                            kind: "view",
                                            id: view.id,
                                        })}
                                    >
                                        {view.name}
                                    </SelectItem>
                                ))}
                                {presetRigs.map((preset) => (
                                    <SelectItem
                                        key={preset.id}
                                        value={formatStoredRig({
                                            kind: "show",
                                            presetId: preset.id,
                                        })}
                                    >
                                        {preset.name}
                                    </SelectItem>
                                ))}
                            </SelectGroup>
                        )}
                    </SelectContent>
                </Select>
                {hasSides && (
                    <SegmentedTextSwitch
                        ariaLabel={t("cinema.inspector.side")}
                        testId="rig-side"
                        className="w-fit"
                        options={[1, 2].map((side) => ({
                            value: String(side),
                            label: t("cinema.inspector.sideN", { side }),
                        }))}
                        selected={String(shot.rigSettings.side ?? 1)}
                        setSelected={(side) =>
                            set({
                                rigSettings: {
                                    ...shot.rigSettings,
                                    side: side === "2" ? 2 : 1,
                                },
                            })
                        }
                    />
                )}
                {!rigKnown && (
                    <p
                        className="text-sub text-text-subtitle"
                        data-testid="rig-missing"
                    >
                        {parsedRig?.kind === "kit"
                            ? t("cinema.inspector.rigVenueNote")
                            : t("cinema.inspector.rigMissingNote", {
                                  rig: rigName(
                                      shot.rig,
                                      shot.rigSettings,
                                      names,
                                      t,
                                  ),
                              })}
                    </p>
                )}
            </Field>

            <Field label={t("cinema.inspector.tightness")}>
                <SegmentedTextSwitch
                    ariaLabel={t("cinema.inspector.tightness")}
                    testId="tightness-switch"
                    className="w-fit"
                    options={TIGHTNESS_OPTIONS.map((tightness) => ({
                        value: tightness,
                        label: t(TIGHTNESS_KEYS[tightness]),
                        testId: `tightness-${tightness}`,
                    }))}
                    selected={shot.tightness}
                    setSelected={(tightness) =>
                        set({ tightness: tightness as Tightness })
                    }
                />
            </Field>

            {/* Optional: a clip is a locked-off angle that cuts in unless these say otherwise */}
            <h4 className="text-sub text-text border-stroke border-t pt-10">
                {t("cinema.inspector.camera")}
            </h4>
            <div className="flex flex-col gap-4">
                <label className="flex items-center justify-between gap-8">
                    <span className="text-body text-text">
                        {t("cinema.inspector.follow")}
                    </span>
                    <Switch
                        data-testid="follow-switch"
                        checked={shotFollows(shot)}
                        onCheckedChange={(follow) => {
                            const { follow: _was, ...rest } = shot.rigSettings;
                            set({
                                rigSettings: follow
                                    ? { ...rest, follow: true }
                                    : rest,
                            });
                        }}
                    />
                </label>
                <span className="text-sub text-text-subtitle">
                    {t("cinema.inspector.followHint")}
                </span>
            </div>

            <Field label={t("cinema.inspector.move")}>
                <Select
                    value={shot.move}
                    onValueChange={(move) =>
                        set({ move: move as MoveId, moveSettings: {} })
                    }
                >
                    <SelectTriggerButton
                        label={t("cinema.inspector.move")}
                        className={TRIGGER_CLASS}
                        data-testid="move-select"
                    />
                    <SelectContent>
                        {MOVES.map((move) => (
                            <SelectItem key={move} value={move}>
                                {t(MOVE_KEYS[move])}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </Field>

            <Field label={t("cinema.inspector.transition")}>
                <div className="flex items-center gap-6">
                    <Select
                        value={shot.transition}
                        onValueChange={(transition) =>
                            set({
                                transition: transition as TransitionId,
                                transitionLength: null,
                            })
                        }
                    >
                        <SelectTriggerButton
                            label={t("cinema.inspector.transition")}
                            className={TRIGGER_CLASS}
                            data-testid="transition-select"
                        />
                        <SelectContent>
                            {TRANSITIONS.map((transition) => (
                                <SelectItem key={transition} value={transition}>
                                    {t(TRANSITION_KEYS[transition])}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    {shot.transition !== "cut" && (
                        <Input
                            data-testid="transition-length"
                            inputMode="numeric"
                            value={length}
                            onChange={(event) => setLength(event.target.value)}
                            onBlur={commitLength}
                            onKeyDown={(event) => {
                                if (event.key === "Enter")
                                    event.currentTarget.blur();
                            }}
                            placeholder={t("cinema.inspector.lengthAuto")}
                            aria-label={t("cinema.inspector.transitionLength")}
                            title={t("cinema.inspector.transitionLength")}
                            compact
                            className="h-28 w-64 shrink-0 px-8"
                        />
                    )}
                </div>
            </Field>

            <Field label={t("cinema.inspector.notes")}>
                <TextArea
                    data-testid="shot-notes"
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    onBlur={() => {
                        const next = notes.trim() === "" ? null : notes;
                        if (next !== shot.notes) set({ notes: next });
                    }}
                    placeholder={t("cinema.inspector.notesPlaceholder")}
                    aria-label={t("cinema.inspector.notes")}
                    rows={2}
                    className="px-8 py-6"
                    style={{ minHeight: 48 }}
                />
            </Field>
        </div>
    );
}

export default function CinemaInspector() {
    const { t: translate } = useTranslate();
    const t = translate as Translate;
    const { shots, presets, isLoading } = useCinemaShow();
    const { beats } = useTimingObjects();
    const selectedShotId = useCinematicsModeStore((s) => s.selectedShotId);
    const safeFrame = useCinematicsModeStore((s) => s.safeFrame);
    const setSafeFrame = useCinematicsModeStore((s) => s.setSafeFrame);
    const chooseCard = useChooseCard(shots);
    const commands = useShotCommands();

    // The shots in track order, for "Shot 2 of 8"
    const ordered = useMemo(() => {
        const indexOfBeat = new Map(beats.map((beat) => [beat.id, beat.index]));
        return [...shots].sort(
            (a, b) =>
                (indexOfBeat.get(a.beatId) ?? Infinity) -
                    (indexOfBeat.get(b.beatId) ?? Infinity) || a.id - b.id,
        );
    }, [shots, beats]);
    const index = ordered.findIndex((shot) => shot.id === selectedShotId);
    const selected = index < 0 ? undefined : ordered[index];

    // A shot removed (deleted, or undone away) is no longer the selection
    useEffect(() => {
        if (!isLoading && selectedShotId !== null && !selected)
            useCinematicsModeStore.getState().selectShot(null);
    }, [isLoading, selectedShotId, selected]);

    return (
        <div
            data-testid="cinema-inspector"
            className="rounded-6 border-stroke bg-fg-1 flex h-full w-xs min-w-0 flex-col border p-12"
        >
            <p className="text-body text-text/60 flex items-center gap-6">
                <FilmSlateIcon size={16} />
                {t("cinema.inspector.title")}
            </p>
            <div className="relative mt-8 flex min-h-0 flex-1 flex-col gap-24 overflow-y-auto">
                {selected ? (
                    <ShotFields
                        key={selected.id}
                        shot={selected}
                        index={index}
                        total={ordered.length}
                    />
                ) : (
                    <div
                        data-testid="shot-empty"
                        className="rounded-6 border-stroke text-sub text-text-subtitle flex flex-col gap-8 border border-dashed p-12"
                    >
                        <span className="text-body text-text">
                            {t("cinema.inspector.noShot")}
                        </span>
                        <span>
                            {ordered.length === 0
                                ? t("cinema.inspector.noShotsHint")
                                : t("cinema.inspector.noShotHint")}
                        </span>
                        <Button
                            variant="secondary"
                            size="compact"
                            data-testid="add-shot"
                            className={`w-full ${BODY_TEXT}`}
                            onClick={commands.addAtPlayhead}
                        >
                            <PlusIcon size={14} />
                            {t("cinema.inspector.addShot")}
                        </Button>
                    </div>
                )}
                <ShotPalette
                    presets={presets}
                    selected={selected}
                    onChoose={chooseCard}
                />
                <section className="flex flex-col gap-6">
                    <h4 className="text-body text-text">
                        {t("cinema.safeFrame.title")}
                    </h4>
                    <SegmentedTextSwitch
                        ariaLabel={t("cinema.safeFrame.title")}
                        testId="safe-frame-switch"
                        className="w-fit"
                        options={SAFE_FRAMES.map((frame) => ({
                            value: frame,
                            label:
                                frame === "off"
                                    ? t("cinema.safeFrame.off")
                                    : frame,
                            testId: `safe-frame-${frame}`,
                        }))}
                        selected={safeFrame}
                        setSelected={(frame) =>
                            setSafeFrame(frame as SafeFrame)
                        }
                    />
                    <p className="text-sub text-text-subtitle">
                        {t("cinema.safeFrame.hint")}
                    </p>
                </section>
            </div>
        </div>
    );
}
