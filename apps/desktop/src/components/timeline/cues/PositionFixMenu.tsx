/**
 * A marked Position cue's fixes, in its menu (`EquipmentLane.tsx`), under the line that says why
 * it's marked: each one click and one undo step, saying what it will do (`positionFix.ts` plans
 * and checks them against the 3D View's planner).
 *
 * - **For:** the performers in the bar's row, or everyone in the cue with the same mark, when
 *   those differ. Choosing one keeps the menu open.
 * - **The fixes** that apply there, each with a line saying what it changes: where it now starts
 *   and ends, and that a toss's catch moves with Start it later.
 * - **All marked steps**: for a cue that is one step of a ripple with other marked steps, the
 *   fixes that clear every one of them at once.
 */
import { useMemo, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import { CheckIcon, WrenchIcon } from "@phosphor-icons/react";
import {
    MENU_ITEM_CLASS,
    MENU_LABEL_CLASS,
    MENU_SEPARATOR_CLASS,
} from "@/components/ui/popupClasses";
import type { DatabaseCue } from "@/db-functions/cues";
import { editCuesMutationOptions } from "@/hooks/queries/useCues";
import { describePerformers } from "@/cues/cueLabel";
import {
    markedPerformers,
    markedRippleSteps,
    positionFixes,
    type FixShow,
    type FixableMark,
    type PositionFix,
} from "@/cues/positionFix";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import type { EditorCues } from "@/cues/useShowCues";

/** Where a count is, in words ("Page 2 count 4") */
type WhereOf = (count: number) => string;

/** What a fix does, in a line under its name */
function useFixWords(
    cue: DatabaseCue,
    whereOf: WhereOf,
    valueName: (value: string, number?: number) => string,
) {
    const { t } = useTranslate();
    return (
        fix: PositionFix,
        each = false,
    ): { title: string; note: string } => {
        const start = whereOf(fix.start);
        const end = whereOf(fix.end);
        if (each)
            return {
                title: t(`cues.fix.each.${fix.kind}`),
                note:
                    fix.kind === "later" && fix.catchMoves
                        ? t("cues.fix.each.laterCatch")
                        : t("cues.fix.each.note"),
            };
        switch (fix.kind) {
            case "later":
                return {
                    title: t("cues.fix.later", { count: fix.counts }),
                    note: fix.catchMoves
                        ? t("cues.fix.laterCatch", { start, end })
                        : t("cues.fix.laterNote", { start, end }),
                };
            case "shortenBefore":
                return {
                    title: t("cues.fix.shortenBefore", {
                        value: valueName(fix.before!.value),
                        count: fix.counts,
                    }),
                    note: t("cues.fix.shortenBeforeNote", {
                        value: valueName(fix.before!.value),
                        from: fix.before!.from,
                        count: fix.before!.to,
                    }),
                };
            case "fewerTurns":
                return {
                    title: t("cues.fix.fewerTurns", {
                        number: fix.turns!.to,
                        count: fix.counts,
                    }),
                    note: t("cues.fix.fewerTurnsNote", {
                        from: valueName(cue.value, fix.turns!.from),
                        to: valueName(cue.value, fix.turns!.to),
                        start,
                        end,
                    }),
                };
            case "lengthen":
                return {
                    title: t("cues.fix.lengthen", { count: fix.length!.to }),
                    note: t("cues.fix.lengthenNote"),
                };
        }
    };
}

export function PositionFixMenu({
    cue,
    show,
    beats,
    rowIds,
    whereOf,
    valueName,
}: {
    cue: DatabaseCue;
    show: EditorCues;
    /** The show's beats, as the compile reads them */
    beats: readonly { id: number; position: number; duration: number }[];
    /** The performers of the row the menu was opened on, or undefined (the folded summary) */
    rowIds?: readonly number[];
    whereOf: WhereOf;
    /** A Position value's name, a toss with its number ("Toss 4") */
    valueName: (value: string, number?: number) => string;
}) {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    const { mutate: edit } = useMutation(editCuesMutationOptions(queryClient));
    const [scope, setScope] = useState<"row" | "all">("row");
    const words = useFixWords(cue, whereOf, valueName);
    const labelFor = (ids: readonly number[]) =>
        describePerformers({
            ids,
            marchers: show.marchers,
            words: {
                performers: (n: number) =>
                    t("cues.label.performers", { count: n }),
            },
        });
    const fixShow: FixShow = useMemo(
        () => ({
            marchers: show.marchers,
            beats,
            cues: show.cues,
            values: show.values,
            propIds: show.propIds,
        }),
        [show, beats],
    );
    const marked = useMemo(() => markedPerformers(show, cue), [show, cue]);
    const mark: FixableMark | null =
        marked.prep.length > 0
            ? "prep"
            : marked.tooShort.length > 0
              ? "tooShort"
              : null;
    const all = mark ? marked[mark] : [];
    const row = rowIds ? all.filter((id) => rowIds.includes(id)) : all;
    const scoped = row.length > 0 && row.length < all.length;
    const ids = scoped && scope === "row" ? row : all;
    const key = ids.join(",");
    const { fixes, rippleFixes, steps } = useMemo(() => {
        if (!mark || ids.length === 0)
            return { fixes: [], rippleFixes: [], steps: 0 };
        const fixes = positionFixes({
            show: fixShow,
            targets: [{ cueId: cue.id, marcherIds: ids }],
            labelFor,
            before: show,
        });
        const targets = markedRippleSteps(fixShow, show, cue.id, mark);
        const rippleFixes =
            targets.length > 1
                ? positionFixes({
                      show: fixShow,
                      targets,
                      labelFor,
                      before: show,
                  })
                : [];
        return { fixes, rippleFixes, steps: targets.length };
        // `labelFor` reads the show's performers, which `show` covers
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fixShow, show, cue.id, mark, key]);
    if (!mark) return null;
    const run = (fix: PositionFix) => {
        useCueSelectionStore.getState().pick(null);
        edit(fix.edit);
    };
    const entry = (fix: PositionFix, testId: string, each = false) => {
        const { title, note } = words(fix, each);
        return (
            <DropdownMenu.Item
                key={`${testId}`}
                data-testid={testId}
                onSelect={() => run(fix)}
                // Two lines: kept whole where a tall menu (a finger's) scrolls
                className={`${MENU_ITEM_CLASS} shrink-0`}
            >
                <span className="flex max-w-240 flex-col whitespace-normal">
                    {title}
                    <span className="text-sub text-text-subtitle">{note}</span>
                </span>
            </DropdownMenu.Item>
        );
    };
    const scopeEntry = (which: "row" | "all", label: string) => (
        <DropdownMenu.Item
            key={which}
            data-testid={`cue-menu-fix-scope-${which}`}
            role="menuitemradio"
            aria-checked={scope === which}
            // Choosing who it's for keeps the menu open on the fixes
            onSelect={(event) => {
                event.preventDefault();
                setScope(which);
            }}
            className={MENU_ITEM_CLASS}
        >
            <span className="flex w-12 shrink-0 justify-center">
                {scope === which && <CheckIcon size={12} />}
            </span>
            {label}
        </DropdownMenu.Item>
    );
    return (
        <>
            <DropdownMenu.Label
                data-testid="cue-menu-fix-heading"
                className={MENU_LABEL_CLASS}
            >
                <span className="flex items-center gap-4">
                    <WrenchIcon size={12} aria-hidden />
                    {t("cues.fix.heading")}
                </span>
            </DropdownMenu.Label>
            {scoped && (
                <>
                    {scopeEntry(
                        "row",
                        t("cues.fix.scopeRow", { name: labelFor(row) ?? "" }),
                    )}
                    {scopeEntry(
                        "all",
                        t("cues.fix.scopeAll", { count: all.length }),
                    )}
                </>
            )}
            {fixes.map((fix) => entry(fix, `cue-menu-fix-${fix.kind}`))}
            {fixes.length === 0 && (
                <DropdownMenu.Label
                    data-testid="cue-menu-fix-none"
                    className={`${MENU_LABEL_CLASS} max-w-240 whitespace-normal`}
                >
                    {t("cues.fix.none")}
                </DropdownMenu.Label>
            )}
            {rippleFixes.length > 0 && (
                <>
                    <DropdownMenu.Label
                        data-testid="cue-menu-fix-all-heading"
                        className={MENU_LABEL_CLASS}
                    >
                        {t("cues.fix.allSteps", { count: steps })}
                    </DropdownMenu.Label>
                    {rippleFixes.map((fix) =>
                        entry(fix, `cue-menu-fix-all-${fix.kind}`, true),
                    )}
                </>
            )}
            <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
        </>
    );
}
