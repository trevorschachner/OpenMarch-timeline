import { useState } from "react";
import clsx from "clsx";
import { useTranslate } from "@tolgee/react";
import { XIcon } from "@phosphor-icons/react";
import { Button, Input } from "@openmarch/ui";
import Shortcut from "@/components/ui/Shortcut";
import type {
    StoredCameraPreset,
    StoredCameraShot,
} from "@/view3d/core/cameraTrack";
import {
    PRESET_DRAG_TYPE,
    presetCards,
    presetOfShot,
    type PresetCard,
} from "../presetCards";
import { MOVE_KEYS, RIG_KEYS, type Translate } from "../shotText";
import { parseStoredRig } from "@/view3d/core/cameraTrack";
import { useCameraTrackEdits } from "../useCameraTrackEdits";
import { RigGlyph } from "./RigGlyph";
import { useCinematicsModeStore } from "@/stores/CinematicsModeStore";

/** What a card does, under its name: its rig and move. */
function cardDetail(card: PresetCard, t: Translate): string {
    const rig = card.preset.rig ? parseStoredRig(card.preset.rig) : null;
    const parts: string[] = [];
    if (rig?.kind === "builtin") parts.push(t(RIG_KEYS[rig.id]));
    if (card.preset.move && card.preset.move !== "hold")
        parts.push(t(MOVE_KEYS[card.preset.move]));
    return parts.join(" · ");
}

/**
 * The shot palette: preset cards, the still angles then the ones with a camera move. A line at
 * the top says what a click does now: with a shot selected it changes that shot's angle, with
 * none it adds a shot at the playhead ("Add as new shots instead" lets go of the selection).
 * Dragging a card onto the Camera track puts a shot on that count, and keys 1 to 9 choose the
 * first nine. The selected shot can be saved as one of the show's presets.
 */
export function ShotPalette({
    presets,
    selected,
    onChoose,
}: {
    presets: readonly StoredCameraPreset[];
    selected: StoredCameraShot | undefined;
    onChoose: (card: PresetCard) => void;
}) {
    const { t: translate } = useTranslate();
    const t = translate as Translate;
    const edits = useCameraTrackEdits();
    const cards = presetCards(presets, t);
    const [naming, setNaming] = useState(false);
    const [name, setName] = useState("");

    const save = () => {
        if (!selected || name.trim().length === 0) return;
        edits.savePreset({ name, preset: presetOfShot(selected) });
        setNaming(false);
        setName("");
    };

    return (
        <section
            aria-label={t("cinema.palette.title")}
            data-testid="shot-palette"
            className="flex flex-col gap-8"
        >
            <div className="flex items-baseline justify-between gap-8">
                <h4 className="text-body text-text">
                    {t("cinema.palette.title")}
                </h4>
                <span className="text-sub text-text-subtitle flex items-center gap-4">
                    <Shortcut keys={["1–9"]} />
                </span>
            </div>
            {/* What a click on a card does now */}
            <div
                data-testid="palette-mode"
                data-mode={selected ? "replace" : "add"}
                className="rounded-6 border-stroke bg-fg-2 text-sub text-text flex flex-col gap-4 border px-8 py-6"
            >
                <span>
                    {selected
                        ? t("cinema.palette.replaceMode")
                        : t("cinema.palette.addMode")}
                </span>
                {selected && (
                    <button
                        type="button"
                        data-testid="palette-add-instead"
                        onClick={() =>
                            useCinematicsModeStore.getState().selectShot(null)
                        }
                        className="text-accent w-fit text-left underline-offset-2 outline-hidden hover:underline focus-visible:underline"
                    >
                        {t("cinema.palette.addInstead")}
                    </button>
                )}
            </div>
            {(["angle", "move"] as const).map((kind) => {
                const group = cards
                    .map((card, index) => ({ card, index }))
                    .filter(({ card }) => card.kind === kind);
                if (group.length === 0) return null;
                return (
                    <div key={kind} className="flex flex-col gap-6">
                        {kind === "move" && (
                            <span className="text-sub text-text-subtitle">
                                {t("cinema.palette.moves")}
                            </span>
                        )}
                        <ul className="grid grid-cols-2 gap-6">
                            {group.map(({ card, index }) => (
                                <li key={card.key} className="relative min-w-0">
                                    <button
                                        type="button"
                                        draggable
                                        data-testid="preset-card"
                                        data-card={card.key}
                                        title={t(
                                            selected
                                                ? "cinema.palette.cardReplace"
                                                : "cinema.palette.cardAdd",
                                            { name: card.name },
                                        )}
                                        onClick={() => onChoose(card)}
                                        onDragStart={(event) => {
                                            event.dataTransfer.setData(
                                                PRESET_DRAG_TYPE,
                                                card.key,
                                            );
                                            event.dataTransfer.effectAllowed =
                                                "copy";
                                        }}
                                        className={clsx(
                                            "rounded-6 border-stroke bg-fg-2 text-text flex w-full min-w-0 cursor-grab items-center gap-8 border p-6 text-left outline-hidden duration-150 ease-out",
                                            "hover:border-accent focus-visible:ring-accent focus-visible:ring-2 active:cursor-grabbing",
                                        )}
                                    >
                                        <RigGlyph
                                            rig={card.preset.rig}
                                            move={card.preset.move}
                                        />
                                        <span className="flex min-w-0 flex-col">
                                            <span className="text-sub truncate">
                                                {card.name}
                                            </span>
                                            <span className="text-sub text-text-subtitle truncate">
                                                {cardDetail(card, t) ||
                                                    t(
                                                        "cinema.palette.showPreset",
                                                    )}
                                            </span>
                                        </span>
                                        {index < 9 && (
                                            <span
                                                aria-hidden="true"
                                                className="text-sub text-text-subtitle ml-auto shrink-0 tabular-nums"
                                            >
                                                {index + 1}
                                            </span>
                                        )}
                                    </button>
                                    {card.showPresetId !== undefined && (
                                        <button
                                            type="button"
                                            data-testid="preset-card-delete"
                                            aria-label={t(
                                                "cinema.palette.deletePreset",
                                                { name: card.name },
                                            )}
                                            title={t(
                                                "cinema.palette.deletePreset",
                                                { name: card.name },
                                            )}
                                            onClick={() =>
                                                edits.deletePreset(
                                                    card.showPresetId!,
                                                )
                                            }
                                            className="bg-fg-1 border-stroke text-text-subtitle hover:text-red absolute -top-4 -right-4 rounded-full border p-2 outline-hidden"
                                        >
                                            <XIcon size={10} />
                                        </button>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </div>
                );
            })}
            {selected &&
                (naming ? (
                    <form
                        className="flex items-center gap-6"
                        onSubmit={(event) => {
                            event.preventDefault();
                            save();
                        }}
                    >
                        <Input
                            autoFocus
                            compact
                            data-testid="preset-name"
                            value={name}
                            maxLength={40}
                            onChange={(event) => setName(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === "Escape") setNaming(false);
                            }}
                            placeholder={t("cinema.palette.namePlaceholder")}
                            aria-label={t("cinema.palette.namePlaceholder")}
                            className="min-w-0 flex-1"
                        />
                        <Button
                            type="submit"
                            size="compact"
                            className="text-(length:--text-body)"
                            disabled={name.trim().length === 0}
                        >
                            {t("cinema.palette.save")}
                        </Button>
                    </form>
                ) : (
                    <Button
                        variant="secondary"
                        size="compact"
                        data-testid="save-preset"
                        onClick={() => setNaming(true)}
                        className="w-full text-(length:--text-body)"
                    >
                        {t("cinema.palette.saveAsPreset")}
                    </Button>
                ))}
        </section>
    );
}
