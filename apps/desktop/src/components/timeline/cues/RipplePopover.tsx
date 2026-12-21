/**
 * The Ripple popover: a Position cue (a toss, a spin, a carve, a position change) passed through
 * its performers one step after another, the wave a guard plays down a form (`cues/ripple.ts`).
 * Opened from the cue's menu in the Position lane and from Ripple… in the command palette.
 *
 * - **Gap**: whole counts between one step's start and the next, so every cue is on a beat and a
 *   toss is caught on one.
 * - **Order**: where the performers stand on the cue's count, or their drill numbers.
 * - **Performers a step**: one, or groups (pairs, threes...).
 * - **The whole ripple**: a cue that is one step of a ripple made before ripples it all again.
 *
 * While it is open the field numbers the performers by step and the lane draws the cues it would
 * leave (`rippleStore`). What wouldn't play (past the show's end, over another Position cue, or
 * what the lane would mark) is said before Ripple is pressed; a step that would start after the
 * show's end keeps Ripple off, so no performer is ever dropped. Ripple is one undo step.
 */
import { useEffect, useMemo, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import clsx from "clsx";
import { WarningIcon } from "@phosphor-icons/react";
import {
    Button,
    Checkbox,
    Select,
    SelectContent,
    SelectItem,
    SelectTriggerCompact,
} from "@openmarch/ui";
import { POPOVER_CLASS } from "@/components/ui/popupClasses";
import type { DatabaseCue } from "@/db-functions/cues";
import { editCuesMutationOptions } from "@/hooks/queries/useCues";
import type { EditorCues } from "@/cues/useShowCues";
import { compileShowCues } from "@/cues/showCues";
import { describePerformers } from "@/cues/cueLabel";
import { cueNaturalLength } from "@/cues/position";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import {
    cuesAfterRipple,
    planRipple,
    rippleMarks,
    rippleSteps,
    rippleWave,
    RIPPLE_ORDERS,
    RIPPLE_GAP_MAX,
    type RippleMarcher,
    type RippleOrder,
} from "@/cues/ripple";
import { firstPreviewCueId } from "@/cues/equipment";
import { useRippleStore } from "@/cues/rippleStore";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { useFieldProperties } from "@/field/editMode/useApplyFieldEdits";

/** The most steps the popover lists; the field numbers them all */
const LISTED_STEPS = 12;

/** The performers of `source` where they stand on spec beat `spec`, with their drill numbers */
function useRippleMarchers(
    show: EditorCues,
    ids: readonly number[],
    spec: number | undefined,
): RippleMarcher[] {
    const resolver = useTimelineResolverStore((s) => s.resolver);
    const version = useTimelineResolverStore((s) => s.version);
    const key = ids.join(",");
    return useMemo(() => {
        void version; // a new version means new answers
        const all = resolver?.marcherIds() ?? [];
        const out = new Float64Array(all.length * 2);
        const placed =
            resolver !== null && spec !== undefined && all.length > 0;
        if (placed) resolver.positionsAt(spec, out);
        const index = new Map(all.map((id, i) => [id, i]));
        return ids.map((id) => {
            const m = show.marchers.find((x) => x.id === id);
            const i = index.get(id);
            return {
                id,
                x: placed && i !== undefined ? out[i * 2]! : 0,
                y: placed && i !== undefined ? out[i * 2 + 1]! : 0,
                prefix: m?.drill_prefix ?? "",
                order: m?.drill_order ?? id,
            };
        });
        // `key` stands for `ids`
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [resolver, version, key, spec, show.marchers]);
}

export function RipplePopover({
    cueId,
    show,
    beats,
    anchor,
    whereOf,
    onClose,
}: {
    cueId: number;
    show: EditorCues;
    /** The timeline's beats in order: a beat's index is its spec beat */
    beats: readonly { id: number; duration: number; position: number }[];
    /** Where it opens, in the lane's own pixels: under the cue's start */
    anchor: { x: number; y: number };
    /** Where a count is, as the timeline says it ("Page 2 count 8") */
    whereOf: (count: number) => string;
    onClose: () => void;
}) {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    const { mutate: edit } = useMutation(editCuesMutationOptions(queryClient));
    const pixelsPerStep = useFieldProperties()?.pixelsPerStep ?? 10;
    const [order, setOrder] = useState<RippleOrder>("leftToRight");
    const [gapText, setGapText] = useState("1");
    const [sizeText, setSizeText] = useState("1");
    const [whole, setWhole] = useState(true);
    const gap = Math.min(
        RIPPLE_GAP_MAX,
        Math.max(1, Math.round(Number(gapText) || 1)),
    );
    const groupSize = Math.max(1, Math.round(Number(sizeText) || 1));
    const cue = show.cues.find((c) => c.id === cueId);
    const countOf = (beatId: number) => show.countOfBeat.get(beatId);
    const wave = useMemo(
        () => (cue ? rippleWave(show.cues, cue.id, countOf) : []),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [show, cue],
    );
    const source: DatabaseCue[] = whole ? wave : cue ? [cue] : [];
    const ids = [...new Set(source.flatMap((c) => c.marcherIds))].sort(
        (a, b) => a - b,
    );
    const first = source[0];
    const spec = first
        ? beats.findIndex((b) => b.id === first.beatId)
        : undefined;
    const marchers = useRippleMarchers(
        show,
        ids,
        spec === undefined || spec < 0 ? undefined : spec,
    );
    const words = {
        performers: (n: number) => t("cues.label.performers", { count: n }),
    };
    const names = (who: readonly number[]) =>
        describePerformers({ ids: who, marchers: show.marchers, words });

    const result = useMemo(() => {
        if (!first) return null;
        const steps = rippleSteps({
            marchers,
            order,
            groupSize,
            // level with each other: within half a step
            together: pixelsPerStep / 2,
        });
        const place = { ...show, beats };
        // A toss at its natural length keeps it at the tempo on each step's count
        const atNatural =
            first.length !== null &&
            cueNaturalLength(place, first, { beatId: first.beatId })?.length ===
                first.length;
        const gone = new Set(source.map((c) => c.id));
        const rest = show.cues.filter((c) => !gone.has(c.id));
        // When reordering a wave, remove every old step from the compiled holds too.
        const withoutSource = atNatural
            ? {
                  ...place,
                  ...compileShowCues(
                      show.marchers,
                      beats,
                      rest,
                      show.values,
                      show.propIds,
                  ),
                  cues: rest,
              }
            : null;
        const plan = planRipple({
            cues: show.cues,
            source,
            steps,
            gap,
            countOf,
            beatIds: show.beatIds,
            lengthAt: withoutSource
                ? (beatId, who) =>
                      cueNaturalLength(
                          withoutSource,
                          { ...first, marcherIds: [...who] },
                          { beatId },
                      )?.length ?? null
                : undefined,
            labelFor: (who) => names(who),
        });
        const after = plan.edit ? cuesAfterRipple(show.cues, plan.edit) : null;
        const marks = after
            ? rippleMarks(
                  compileShowCues(
                      show.marchers,
                      beats,
                      after,
                      show.values,
                      show.propIds,
                  ).compiled,
                  plan.placements,
                  first.value,
                  firstPreviewCueId(show.cues),
              )
            : [];
        return { steps, plan, after, marks };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [show, beats, marchers, order, groupSize, gap, whole, pixelsPerStep]);

    // The field numbers the performers and the lane draws the ripple while this is open
    useEffect(() => {
        if (!result) return;
        const steps = new Map<number, number>();
        result.steps.forEach((who, i) =>
            who.forEach((id) => steps.set(id, i + 1)),
        );
        useRippleStore.getState().preview(steps, result.after);
    }, [result]);
    useEffect(() => () => useRippleStore.getState().preview(null, null), []);

    if (!cue || !first || !result) return null;
    const { plan, marks } = result;
    const placements = plan.placements;
    const last = placements[placements.length - 1];
    const span = last
        ? last.count + (last.length ?? 1) - placements[0]!.count
        : 0;

    // What won't play, said before it's made: one line per kind of trouble, naming who
    const whoWith = (pick: (i: number) => readonly number[]) => [
        ...new Set(placements.flatMap((_, i) => pick(i))),
    ];
    const afterEnd = placements.filter((p) =>
        p.trouble.some((x) => x.kind === "afterEnd"),
    );
    const problems: { key: string; text: string }[] = [];
    if (afterEnd.length > 0)
        problems.push({
            key: "afterEnd",
            text: t("cues.ripple.afterEnd", {
                count: afterEnd.length,
                names: names(afterEnd.flatMap((p) => p.marcherIds)),
            }),
        });
    const lines: [string, readonly number[]][] = [
        [
            "pastEnd",
            whoWith((i) =>
                placements[i]!.trouble.some((x) => x.kind === "pastEnd")
                    ? placements[i]!.marcherIds
                    : [],
            ),
        ],
        [
            "overlap",
            whoWith((i) =>
                placements[i]!.trouble.flatMap((x) =>
                    x.kind === "overlap" ? x.marcherIds : [],
                ),
            ),
        ],
        ["wrongEquipment", whoWith((i) => marks[i]?.wrongEquipment ?? [])],
        ["tooShort", whoWith((i) => marks[i]?.tooShort ?? [])],
        ["notPlayed", whoWith((i) => marks[i]?.notPlayed ?? [])],
        ["rushed", whoWith((i) => marks[i]?.rushed ?? [])],
    ];
    for (const [key, who] of lines)
        if (who.length > 0)
            problems.push({
                key,
                text: t(`cues.ripple.${key}`, { names: names(who) }),
            });

    const commit = () => {
        if (!plan.edit) return;
        useCueSelectionStore.getState().pick(null);
        edit(plan.edit);
        onClose();
    };
    const field =
        "rounded-6 border-stroke bg-fg-2 text-body touch:h-44 h-26 w-64 border px-8 text-right";
    return (
        <Popover.Root
            open
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
        >
            <Popover.Anchor asChild>
                <div
                    aria-hidden
                    className="pointer-events-none absolute h-0 w-0"
                    style={{ left: anchor.x, top: anchor.y }}
                />
            </Popover.Anchor>
            <Popover.Portal>
                <Popover.Content
                    data-testid="ripple-popover"
                    // Beside the cue, in the timeline, so the field's numbers stay in view
                    side="right"
                    align="start"
                    sideOffset={6}
                    collisionPadding={8}
                    onOpenAutoFocus={(e) => e.preventDefault()}
                    onKeyDown={(e) => {
                        // The timeline's own keys stay out of the fields
                        if (e.key !== "Escape") e.stopPropagation();
                        if (
                            e.key === "Enter" &&
                            e.target instanceof HTMLInputElement
                        ) {
                            e.preventDefault();
                            commit();
                        }
                    }}
                    className={clsx(
                        POPOVER_CLASS,
                        "z-50 flex w-300 flex-col gap-8",
                    )}
                >
                    <div className="text-body font-medium">
                        {t("cues.ripple.title", {
                            count: ids.length,
                            where: whereOf(placements[0]?.count ?? 0),
                        })}
                    </div>
                    {wave.length > 1 && (
                        <label className="text-body flex items-center gap-8">
                            <Checkbox
                                data-testid="ripple-whole"
                                checked={whole}
                                onCheckedChange={(v) => setWhole(v === true)}
                            />
                            {t("cues.ripple.whole", { count: wave.length })}
                        </label>
                    )}
                    <label className="text-body flex items-center justify-between gap-8">
                        {t("cues.ripple.order")}
                        <Select
                            value={order}
                            onValueChange={(v) => setOrder(v as RippleOrder)}
                        >
                            <SelectTriggerCompact
                                label={t("cues.ripple.order")}
                            />
                            <SelectContent>
                                {RIPPLE_ORDERS.map((o) => (
                                    <SelectItem
                                        key={o}
                                        value={o}
                                        data-testid={`ripple-order-${o}`}
                                    >
                                        {t(`cues.ripple.orders.${o}`)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </label>
                    <label className="text-body flex items-center justify-between gap-8">
                        {t("cues.ripple.gap")}
                        <input
                            data-testid="ripple-gap"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={RIPPLE_GAP_MAX}
                            step={1}
                            value={gapText}
                            onChange={(e) => setGapText(e.target.value)}
                            onBlur={() => setGapText(String(gap))}
                            className={field}
                        />
                    </label>
                    <label className="text-body flex items-center justify-between gap-8">
                        {t("cues.ripple.groupSize")}
                        <input
                            data-testid="ripple-group-size"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={Math.max(1, ids.length)}
                            step={1}
                            value={sizeText}
                            onChange={(e) => setSizeText(e.target.value)}
                            onBlur={() => setSizeText(String(groupSize))}
                            className={field}
                        />
                    </label>
                    <p
                        data-testid="ripple-summary"
                        className="text-sub text-text-subtitle"
                    >
                        {t("cues.ripple.summary", {
                            steps: placements.length,
                            count: span,
                        })}
                    </p>
                    <ol
                        data-testid="ripple-steps"
                        className="text-sub rounded-6 border-stroke flex max-h-128 flex-col gap-2 overflow-y-auto border p-4"
                    >
                        {placements.slice(0, LISTED_STEPS).map((p) => (
                            <li
                                key={p.step}
                                data-testid="ripple-step"
                                className="flex items-baseline gap-8 px-4"
                            >
                                <span className="bg-accent text-text-invert rounded-full px-6 tabular-nums">
                                    {p.step + 1}
                                </span>
                                <span className="min-w-0 flex-1 truncate">
                                    {names(p.marcherIds)}
                                </span>
                                <span className="text-text-subtitle whitespace-nowrap">
                                    {whereOf(p.count)}
                                </span>
                            </li>
                        ))}
                        {placements.length > LISTED_STEPS && (
                            <li className="text-text-subtitle px-4">
                                {t("cues.ripple.more", {
                                    count: placements.length - LISTED_STEPS,
                                })}
                            </li>
                        )}
                    </ol>
                    {problems.length > 0 && (
                        <ul
                            data-testid="ripple-problems"
                            className="text-sub flex flex-col gap-4"
                        >
                            {problems.map((p) => (
                                <li
                                    key={p.key}
                                    data-testid={`ripple-problem-${p.key}`}
                                    className="flex items-start gap-6"
                                >
                                    <WarningIcon
                                        size={14}
                                        className="text-yellow mt-2 shrink-0"
                                        aria-hidden
                                    />
                                    {p.text}
                                </li>
                            ))}
                            {plan.edit && (
                                <li className="text-text-subtitle">
                                    {t("cues.ripple.marked")}
                                </li>
                            )}
                        </ul>
                    )}
                    <div className="flex justify-end gap-8">
                        <Button
                            size="compact"
                            variant="secondary"
                            onClick={onClose}
                        >
                            {t("cues.ripple.cancel")}
                        </Button>
                        <Button
                            size="compact"
                            data-testid="ripple-commit"
                            disabled={!plan.edit}
                            onClick={commit}
                        >
                            {t("cues.ripple.commit")}
                        </Button>
                    </div>
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
