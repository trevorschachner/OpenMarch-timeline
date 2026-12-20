/**
 * PROTOTYPE, throw away: cue sheet; question: does a tracking sheet with groupings beat lanes for
 * authoring cues?
 *
 * A tracking sheet in the style of ETC Eos's spreadsheet, in place of the timeline body (dev builds
 * and the browser test harness only, `CUE_SHEET_PROTOTYPE_ENABLED`): counts run down, groups run
 * across, a cell shows the group's value at that count. It reads the real compiled cues and writes real cues through the existing planners
 * (`equipment.ts`, `facing.ts`, `visible.ts`), a whole multi-cell edit as one undo step. Looks are
 * in memory only. Text is hard-coded English where the app has no key: this is dev-only.
 * Design: `cue-sheet-v3.prototype.html` beside this file.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import clsx from "clsx";
import { useTranslate } from "@tolgee/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    CaretDownIcon,
    CaretRightIcon,
    TableIcon,
    ArrowCounterClockwiseIcon,
    ArrowSquareOutIcon,
    ArrowSquareInIcon,
} from "@phosphor-icons/react";
import { getButtonClassName, Input } from "@openmarch/ui";
import { VISIBLE_OFF } from "@openmarch/core";
import { useShowCues } from "../useShowCues";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useDatabaseReady } from "@/hooks/useDatabaseReady";
import { allItemsQueryOptions } from "@/hooks/queries/useItems";
import {
    allTagsQueryOptions,
    marcherIdsForAllTagIdsQueryOptions,
} from "@/hooks/queries/tags/queries";
import { getTagName } from "@/db-functions/tag";
import { editCuesMutationOptions } from "@/hooks/queries/useCues";
import { getTranslatedSectionName } from "@/global/classes/Sections";
import { activeFieldEditor } from "@/field/editor/activeFieldEditor";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import type { DatabaseCue } from "@/db-functions/cues";
import { catalogByFamily, itemKeyOf } from "../equipmentItems";
import { directionOf, formatDegrees, FACING_PICKS } from "../facing";
import { describePerformers, type LabelWords } from "../cueLabel";
import {
    cellParts,
    countPlaces,
    CueDraft,
    familyOfPerformer,
    sheetColumns,
    sheetRows,
    SHEET_TYPES,
    storedValueOf,
    whyLines,
    writeSet,
    type ColumnMode,
    type SheetColumn,
    type SheetSet,
    type SheetType,
    type ShownType,
    type ValueNames,
    type WriteContext,
} from "./cueSheetModel.prototype";

// ---------- open/closed ----------

/**
 * Where the prototype shows: dev builds, and the browser test harness's build (a production
 * build with `VITE_PUBLIC_PLAYWRIGHT_SESSION`), so a smoke test can reach it.
 */
export const CUE_SHEET_PROTOTYPE_ENABLED: boolean =
    import.meta.env.DEV || !!import.meta.env.VITE_PUBLIC_PLAYWRIGHT_SESSION;

export const useCueSheetPrototypeStore = create<{
    open: boolean;
    /** In its own window, so the field stays in view; otherwise in place of the timeline */
    popped: boolean;
    toggle: () => void;
    setPopped: (popped: boolean) => void;
    close: () => void;
}>((set) => ({
    open: false,
    popped: false,
    toggle: () => set((s) => ({ open: !s.open, popped: false })),
    setPopped: (popped) => set({ open: true, popped }),
    close: () => set({ open: false, popped: false }),
}));

/** The child window's name, which main allows in dev builds (electron/main/index.ts) */
export const CUE_SHEET_WINDOW_NAME = "om-cue-sheet";

/**
 * The sheet in its own window: a same-origin child window the editor renders into with a portal,
 * so it shares the editor's stores and queries and edits land on the field at once. Styles and
 * the theme are copied across; keys the sheet doesn't use go back to the editor, so undo works
 * from either window. Closing the window closes the sheet.
 */
export function CueSheetWindow() {
    const close = useCueSheetPrototypeStore((s) => s.close);
    const [host, setHost] = useState<HTMLElement | null>(null);
    useEffect(() => {
        const child = window.open(
            "about:blank",
            CUE_SHEET_WINDOW_NAME,
            "width=1100,height=720",
        );
        if (!child) {
            close();
            return;
        }
        const doc = child.document;
        doc.title = "Cue sheet · prototype";
        const base = doc.createElement("base");
        base.href = document.baseURI;
        doc.head.appendChild(base);
        // The editor's rules as text: links copied into a blank child window don't load
        let copied = "";
        const copyStyles = () => {
            const texts: string[] = [];
            for (const sheet of Array.from(document.styleSheets)) {
                try {
                    texts.push(
                        Array.from(sheet.cssRules)
                            .map((r) => r.cssText)
                            .join("\n"),
                    );
                } catch {
                    // a sheet from another origin can't be read
                }
            }
            const all = texts.join("\n");
            if (all === copied) return;
            copied = all;
            doc.head
                .querySelectorAll("[data-om-copied]")
                .forEach((n) => n.remove());
            const style = doc.createElement("style");
            style.setAttribute("data-om-copied", "");
            style.textContent = all;
            doc.head.appendChild(style);
        };
        const copyTheme = () => {
            for (const a of Array.from(document.documentElement.attributes))
                doc.documentElement.setAttribute(a.name, a.value);
            doc.body.className = document.body.className;
        };
        copyStyles();
        copyTheme();
        doc.body.style.margin = "0";
        // Vite swaps style tags on hot reload, and the theme lives on <html>
        let pending = 0;
        const styleWatch = new MutationObserver(() => {
            window.clearTimeout(pending);
            pending = window.setTimeout(copyStyles, 100);
        });
        styleWatch.observe(document.head, {
            childList: true,
            subtree: true,
            characterData: true,
        });
        const themeWatch = new MutationObserver(copyTheme);
        themeWatch.observe(document.documentElement, { attributes: true });
        themeWatch.observe(document.body, { attributes: true });

        const root = doc.createElement("div");
        root.className = "bg-bg-1 text-text flex h-screen min-h-0 p-8";
        doc.body.appendChild(root);
        setHost(root);

        // Shortcuts are bound on the editor's window: hand it the keys typed here
        const forward = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement | null;
            if (t?.closest("input, textarea, [contenteditable]")) return;
            const copy = new KeyboardEvent(e.type, e);
            if (!window.dispatchEvent(copy)) e.preventDefault();
        };
        child.addEventListener("keydown", forward);
        child.addEventListener("keyup", forward);
        let closing = false;
        child.addEventListener("pagehide", () => {
            if (!closing) close();
        });
        return () => {
            closing = true;
            window.clearTimeout(pending);
            styleWatch.disconnect();
            themeWatch.disconnect();
            setHost(null);
            child.close();
        };
    }, [close]);
    return host ? createPortal(<CueSheetPrototype />, host) : null;
}

/** The dev-only switch between the timeline and the sheet */
export function CueSheetToggle() {
    const open = useCueSheetPrototypeStore((s) => s.open);
    const toggle = useCueSheetPrototypeStore((s) => s.toggle);
    return (
        <button
            type="button"
            data-testid="cue-sheet-toggle"
            aria-pressed={open}
            title={open ? "Back to the timeline" : "Cue sheet (prototype)"}
            onMouseDown={(e) => e.preventDefault()}
            onClick={toggle}
            className={clsx(
                "rounded-4 enabled:hover:bg-fg-2 focus-visible:ring-accent flex size-24 items-center justify-center outline-hidden duration-150 ease-out focus-visible:ring-2",
                open
                    ? "text-accent bg-accent/10"
                    : "text-text enabled:hover:text-accent",
            )}
        >
            <TableIcon size={16} weight={open ? "fill" : "regular"} />
        </button>
    );
}

// ---------- looks (in memory) ----------

interface LookPart {
    readonly set: SheetSet;
    /** Only performers of this section family ("Guard") */
    readonly family?: string;
}
interface Look {
    readonly name: string;
    readonly summary: string;
    readonly parts: readonly LookPart[];
}
const LOOKS: readonly Look[] = [
    {
        name: "Hit",
        summary: "Facing front",
        parts: [{ set: { type: "facing", choice: { kind: "front" } } }],
    },
    {
        name: "Away",
        summary: "Facing back",
        parts: [{ set: { type: "facing", choice: { kind: "back" } } }],
    },
    {
        name: "Hide",
        summary: "Hidden",
        parts: [{ set: { type: "visible", on: false } }],
    },
    {
        name: "Guard rifles",
        summary: "Guard: rifle, side 2",
        parts: [
            { set: { type: "equipment", choice: "rifle" }, family: "Guard" },
            {
                set: { type: "facing", choice: { kind: "side2" } },
                family: "Guard",
            },
        ],
    },
];

/** A look written: which cues it made, found again by what they store */
interface LookMark {
    readonly look: string;
    readonly type: SheetType;
    readonly beatId: number;
    readonly value: string;
    readonly ids: readonly number[];
}

const TYPE_NAME: Record<SheetType, string> = {
    equipment: "Equipment",
    facing: "Facing",
    visible: "Visible",
};
const TYPE_TEXT: Record<SheetType, string> = {
    equipment: "text-green",
    facing: "text-accent",
    visible: "text-yellow",
};
const TYPE_DOT: Record<SheetType, string> = {
    equipment: "bg-green",
    facing: "bg-accent",
    visible: "bg-yellow",
};

const chip = (on: boolean) =>
    `${getButtonClassName({ variant: on ? "primary" : "secondary", size: "compact" })} text-sub`;

interface Cell {
    readonly col: string;
    readonly row: number;
}

// ---------- the sheet ----------

export default function CueSheetPrototype() {
    const { t } = useTranslate();
    const ready = useDatabaseReady();
    const show = useShowCues();
    const timing = useTimingObjects();
    const { data: items } = useQuery({
        ...allItemsQueryOptions(),
        enabled: ready,
    });
    const { data: tags } = useQuery({
        ...allTagsQueryOptions(),
        enabled: ready,
    });
    const { data: tagIds } = useQuery({
        ...marcherIdsForAllTagIdsQueryOptions(),
        enabled: ready,
    });
    const queryClient = useQueryClient();
    const { mutate: edit } = useMutation(editCuesMutationOptions(queryClient));
    const playheadBeat = useTimelineSelectionStore((s) => s.playheadBeat);

    const [mode, setMode] = useState<ColumnMode>("families");
    const [open, setOpen] = useState<Record<string, boolean>>({});
    const [shown, setShown] = useState<ShownType>("facing");
    const [writeType, setWriteType] = useState<SheetType>("facing");
    const [sel, setSel] = useState<{ a: Cell; b: Cell } | null>(null);
    const [why, setWhy] = useState<(Cell & { type: SheetType }) | null>(null);
    const [extraRows, setExtraRows] = useState<number[]>([]);
    const [length, setLength] = useState<number | null>(null);
    const [marks, setMarks] = useState<LookMark[]>([]);
    const [addAt, setAddAt] = useState("");
    const dragging = useRef(false);
    const rootRef = useRef<HTMLDivElement>(null);
    const popped = useCueSheetPrototypeStore((s) => s.popped);
    const setPopped = useCueSheetPrototypeStore((s) => s.setPopped);
    useEffect(() => {
        const win = rootRef.current?.ownerDocument.defaultView ?? window;
        const up = () => (dragging.current = false);
        win.addEventListener("pointerup", up);
        return () => win.removeEventListener("pointerup", up);
    }, []);

    const typeOfEdit: SheetType = shown === "all" ? writeType : shown;

    const performers = show?.marchers ?? [];
    const props = useMemo(
        () =>
            (items ?? [])
                .filter((i) => i.kind === "prop")
                .map((i) => ({
                    id: i.marcher_id,
                    name:
                        i.marcher.name ??
                        `${i.marcher.drill_prefix}${i.marcher.drill_order}`,
                })),
        [items],
    );
    const drillOf = useMemo(() => {
        const names = new Map<number, string>([
            ...performers.map((m): [number, string] => [m.id, m.drill_number]),
            ...props.map((p): [number, string] => [p.id, p.name]),
        ]);
        return (id: number) => names.get(id) ?? `#${id}`;
    }, [performers, props]);

    const columns = useMemo(
        () =>
            sheetColumns(
                {
                    performers,
                    props,
                    tags: (tags ?? []).map((tag) => ({
                        id: tag.id,
                        name: getTagName({ tag_id: tag.id, name: tag.name }),
                        ids: tagIds?.get(tag.id) ?? [],
                    })),
                    sectionName: (s) => getTranslatedSectionName(s, t),
                },
                mode,
                open,
            ),
        [performers, props, tags, tagIds, mode, open, t],
    );

    const places = useMemo(
        () => (show && timing ? countPlaces(timing.pages, show) : new Map()),
        [show, timing],
    );
    const pageStarts = useMemo(
        () =>
            [...places].filter(([, w]) => w.ct === 1).map(([c]) => c as number),
        [places],
    );
    const rows = useMemo(
        () => (show ? sheetRows(show, shown, pageStarts, extraRows) : []),
        [show, shown, pageStarts, extraRows],
    );
    const whereOf = (c: number) => {
        const w = places.get(c);
        return w ? `pg ${w.page} ct ${w.ct}` : `count ${c}`;
    };

    const names: ValueNames = useMemo(
        () => ({
            equipment: (value) => {
                const flag = show?.flags.find((f) => f.value === value);
                if (flag) return flag.name;
                const key = value === null ? "none" : itemKeyOf(value);
                if (key === "none" || key === "winds" || key === "battery")
                    return t(`cues.value.${key}`);
                return key ? t(`cues.item.${key}`) : (value ?? "");
            },
            facing: (deg) => {
                const dir = directionOf(deg);
                return dir ? t(`cues.facing.${dir}`) : formatDegrees(deg);
            },
            visible: (value) =>
                t(
                    value === VISIBLE_OFF
                        ? "cues.value.visibleOff"
                        : "cues.value.visibleOn",
                ),
        }),
        [show, t],
    );
    const words: LabelWords = useMemo(
        () => ({
            performers: (n) => t("cues.label.performers", { count: n }),
        }),
        [t],
    );
    const cueName = (cue: DatabaseCue) =>
        cue.label ??
        describePerformers({
            ids: cue.marcherIds,
            marchers: performers,
            words,
        });

    // the in-memory map from written cue ids to the look that wrote them
    const lookOfCue = useMemo(() => {
        const map = new Map<number, string>();
        for (const cue of show?.cues ?? [])
            for (const m of marks)
                if (
                    cue.type === m.type &&
                    cue.beatId === m.beatId &&
                    cue.value === m.value &&
                    cue.marcherIds.some((id) => m.ids.includes(id))
                )
                    map.set(cue.id, m.look);
        return map;
    }, [show, marks]);

    // ---------- selection ----------
    const colKeys = columns.map((c) => c.key);
    const selected: Cell[] = useMemo(() => {
        if (!sel) return [];
        const ci = [colKeys.indexOf(sel.a.col), colKeys.indexOf(sel.b.col)];
        const ri = [rows.indexOf(sel.a.row), rows.indexOf(sel.b.row)];
        if (ci.includes(-1) || ri.includes(-1)) return [];
        const out: Cell[] = [];
        for (let i = Math.min(...ci); i <= Math.max(...ci); i++)
            for (let j = Math.min(...ri); j <= Math.max(...ri); j++)
                out.push({ col: colKeys[i], row: rows[j] });
        return out;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sel, colKeys.join(), rows]);
    const selKeys = new Set(selected.map((s) => `${s.col}|${s.row}`));
    const selCols = [...new Set(selected.map((s) => s.col))]
        .map((k) => columns.find((c) => c.key === k))
        .filter((c): c is SheetColumn => !!c);
    const selRows = [...new Set(selected.map((s) => s.row))].sort(
        (a, b) => a - b,
    );
    const selIds = [...new Set(selCols.flatMap((c) => c.ids))];

    const seekTo = (c: number) => {
        if (!show || !timing) return;
        const index = timing.beats.findIndex((b) => b.id === show.beatIds[c]);
        if (index >= 0) useTimelineSelectionStore.getState().seek(index);
    };
    const playheadCount = (() => {
        const beat = timing?.beats[Math.max(0, Math.round(playheadBeat))];
        return beat && show ? show.countOfBeat.get(beat.id) : undefined;
    })();

    // ---------- writes ----------
    const ctx: WriteContext | null = show
        ? {
              show,
              words,
              pluralOf: (id) => t(`cues.plural.${itemKeyOf(id) ?? ""}`),
          }
        : null;
    const familyOfId = (id: number) => {
        const m = performers.find((p) => p.id === id);
        return m ? familyOfPerformer(m) : null;
    };

    /** Writes `parts` on every selected row for every selected column, as one edit */
    const write = (parts: readonly LookPart[], look?: string) => {
        if (!show || !ctx || selRows.length === 0) return;
        const draft = new CueDraft(show.cues);
        const newMarks: LookMark[] = [];
        for (const row of selRows)
            for (const part of parts) {
                const ids = part.family
                    ? selIds.filter((id) => familyOfId(id) === part.family)
                    : selIds;
                writeSet(ctx, draft, part.set, row, ids, length);
                if (look && ids.length > 0)
                    newMarks.push({
                        look,
                        type: part.set.type,
                        beatId: show.beatIds[row],
                        value: storedValueOf(part.set),
                        ids,
                    });
            }
        const plan = draft.toEdit((ids) =>
            describePerformers({ ids, marchers: performers, words }),
        );
        if (
            plan.deletedCueIds.length +
                plan.modifiedCues.length +
                plan.newCues.length ===
            0
        )
            return;
        if (newMarks.length > 0) setMarks((m) => [...m, ...newMarks]);
        edit(plan);
    };
    const clearHere = () => {
        if (!show || selRows.length === 0) return;
        const draft = new CueDraft(show.cues);
        const types = shown === "all" ? SHEET_TYPES : [shown];
        for (const row of selRows)
            draft.clear(types, show.beatIds[row], selIds);
        const plan = draft.toEdit((ids) =>
            describePerformers({ ids, marchers: performers, words }),
        );
        if (
            plan.deletedCueIds.length +
                plan.modifiedCues.length +
                plan.newCues.length >
            0
        )
            edit(plan);
    };

    if (!show || !timing)
        return (
            <div
                data-testid="cue-sheet"
                className="bg-fg-1 border-stroke rounded-6 text-body text-text-subtitle flex flex-1 items-center justify-center border"
            >
                Loading cues…
            </div>
        );

    // header bands
    const bands: { name: string; span: number }[] = [];
    if (mode === "families" || mode === "performers")
        for (const c of columns) {
            const last = bands[bands.length - 1];
            if (last && last.name === (c.band ?? "")) last.span++;
            else bands.push({ name: c.band ?? "", span: 1 });
        }

    const valueOptions: { label: string; set: SheetSet; group?: string }[] =
        typeOfEdit === "facing"
            ? FACING_PICKS.map((p) => ({
                  label: t(`cues.facing.${p}`),
                  set: { type: "facing", choice: { kind: p } },
              }))
            : typeOfEdit === "visible"
              ? [
                    {
                        label: t("cues.value.visibleOn"),
                        set: { type: "visible", on: true },
                    },
                    {
                        label: t("cues.value.visibleOff"),
                        set: { type: "visible", on: false },
                    },
                ]
              : [
                    {
                        label: t("cues.value.usual"),
                        set: { type: "equipment", choice: "usual" },
                    },
                    ...catalogByFamily().flatMap(({ family, items: its }) =>
                        its.map((item) => ({
                            label: t(`cues.item.${itemKeyOf(item.id)}`),
                            set: {
                                type: "equipment" as const,
                                choice: itemKeyOf(item.id)!,
                            },
                            group: t(`cues.family.${family}`),
                        })),
                    ),
                    ...show.flags.map((f) => ({
                        label: f.name,
                        set: { type: "equipment" as const, choice: f.value },
                        group: "Show flags",
                    })),
                    {
                        label: t("cues.value.none"),
                        set: { type: "equipment", choice: "none" },
                    },
                ];
    const groupsOfOptions = [
        ...new Set(valueOptions.map((o) => o.group ?? "")),
    ].map((g) => ({
        group: g,
        options: valueOptions.filter((o) => (o.group ?? "") === g),
    }));

    const whyCol = why ? columns.find((c) => c.key === why.col) : undefined;
    const whyRows =
        why && whyCol
            ? whyLines(
                  show,
                  whyCol,
                  why.row,
                  why.type,
                  names,
                  drillOf,
                  whereOf,
                  cueName,
                  lookOfCue,
              )
            : [];

    const cellPress = (cell: Cell, shift: boolean) => {
        setSel((s) =>
            shift && s ? { a: s.a, b: cell } : { a: cell, b: cell },
        );
        dragging.current = true;
        // PROTOTYPE: the why for a single cell shows with its selection, so a click never has two meanings
        setWhy(shift || shown === "all" ? null : { ...cell, type: shown });
        seekTo(cell.row);
    };

    let lastPage: string | null = null;
    return (
        <div
            ref={rootRef}
            data-testid="cue-sheet"
            className="bg-fg-1 border-stroke rounded-6 text-body flex min-h-0 min-w-0 flex-1 flex-col gap-8 border p-8"
        >
            {/* toolbar */}
            <div className="flex flex-wrap items-center gap-4">
                {!popped && <CueSheetToggle />}
                <span className="text-sub text-text-subtitle mr-4 font-medium">
                    Cue sheet · prototype
                </span>
                <button
                    type="button"
                    data-testid="cue-sheet-pop"
                    title={
                        popped
                            ? "Back into the editor, in place of the timeline"
                            : "Open in its own window, so the field stays in view"
                    }
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setPopped(!popped)}
                    className="rounded-4 enabled:hover:bg-fg-2 text-text enabled:hover:text-accent flex size-24 items-center justify-center"
                >
                    {popped ? (
                        <ArrowSquareInIcon size={16} />
                    ) : (
                        <ArrowSquareOutIcon size={16} />
                    )}
                </button>
                <span className="text-sub text-text-subtitle ml-8">
                    Columns
                </span>
                {(
                    [
                        ["families", "Families › sections"],
                        ["sections", "Sections"],
                        ["tags", "Tags"],
                        ["performers", "Performers"],
                    ] as const
                ).map(([k, n]) => (
                    <button
                        key={k}
                        type="button"
                        className={chip(mode === k)}
                        onClick={() => {
                            setMode(k);
                            setSel(null);
                        }}
                    >
                        {n}
                    </button>
                ))}
                <span className="text-sub text-text-subtitle ml-8">Show</span>
                {(["equipment", "facing", "visible", "all"] as const).map(
                    (k) => (
                        <button
                            key={k}
                            type="button"
                            data-testid={`cue-sheet-type-${k}`}
                            className={chip(shown === k)}
                            onClick={() => setShown(k)}
                        >
                            {k === "all" ? (
                                <span className="flex items-center gap-2">
                                    {SHEET_TYPES.map((ty) => (
                                        <span
                                            key={ty}
                                            className={clsx(
                                                "size-6 rounded-full",
                                                TYPE_DOT[ty],
                                            )}
                                        />
                                    ))}
                                    <span className="ml-2">Every change</span>
                                </span>
                            ) : (
                                TYPE_NAME[k]
                            )}
                        </button>
                    ),
                )}
            </div>

            <div className="flex min-h-0 flex-1 gap-8">
                {/* the sheet */}
                <div className="bg-modal border-stroke rounded-6 min-h-0 min-w-0 flex-1 overflow-auto border">
                    <table className="w-max min-w-full border-separate border-spacing-0 select-none">
                        <thead className="bg-modal sticky top-0 z-10">
                            {bands.length > 0 && (
                                <tr>
                                    <th className="bg-modal sticky left-0" />
                                    {bands.map((b, i) => (
                                        <th
                                            key={`${b.name}-${i}`}
                                            colSpan={b.span}
                                            className="text-sub text-text-subtitle px-8 pt-4 text-left font-medium"
                                        >
                                            <div className="border-stroke flex items-center gap-2 border-b-2 pb-2">
                                                {mode === "families" &&
                                                b.name !== "Props" ? (
                                                    <button
                                                        type="button"
                                                        className="hover:text-accent flex items-center gap-2"
                                                        onClick={() => {
                                                            setOpen((o) => ({
                                                                ...o,
                                                                [b.name]:
                                                                    o[
                                                                        b.name
                                                                    ] === false,
                                                            }));
                                                            setSel(null);
                                                        }}
                                                    >
                                                        {open[b.name] ===
                                                        false ? (
                                                            <CaretRightIcon
                                                                size={12}
                                                            />
                                                        ) : (
                                                            <CaretDownIcon
                                                                size={12}
                                                            />
                                                        )}
                                                        {b.name}
                                                    </button>
                                                ) : (
                                                    b.name
                                                )}
                                            </div>
                                        </th>
                                    ))}
                                </tr>
                            )}
                            <tr>
                                <th className="bg-modal border-stroke text-sub text-text-subtitle sticky left-0 border-b px-8 py-4 text-left font-medium">
                                    When
                                </th>
                                {columns.map((c) => (
                                    <th
                                        key={c.key}
                                        data-testid={`cue-sheet-col-${c.key}`}
                                        title="Select these performers on the field"
                                        onClick={() =>
                                            activeFieldEditor()?.select([
                                                ...c.ids,
                                            ])
                                        }
                                        className="border-stroke hover:text-accent cursor-pointer border-b px-8 py-4 text-left align-bottom font-medium whitespace-nowrap"
                                    >
                                        {c.name}{" "}
                                        <span className="text-text-subtitle text-sub font-normal">
                                            {c.ids.length}
                                        </span>
                                        <span className="text-text-subtitle text-sub block font-normal">
                                            {c.kind}
                                        </span>
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.flatMap((r) => {
                                const w = places.get(r);
                                const out = [];
                                if (w && w.page !== lastPage) {
                                    lastPage = w.page;
                                    out.push(
                                        <tr key={`page-${r}`}>
                                            <td
                                                colSpan={columns.length + 1}
                                                className="bg-fg-2 text-sub px-8 py-2 font-semibold"
                                            >
                                                Page {w.page}
                                            </td>
                                        </tr>,
                                    );
                                }
                                out.push(
                                    <tr
                                        key={r}
                                        data-testid={`cue-sheet-row-${r}`}
                                    >
                                        <td
                                            onClick={() => seekTo(r)}
                                            className={clsx(
                                                "bg-modal border-stroke text-sub sticky left-0 cursor-pointer border-b px-8 py-4 whitespace-nowrap tabular-nums",
                                                r === playheadCount
                                                    ? "text-accent font-semibold"
                                                    : "text-text-subtitle",
                                            )}
                                        >
                                            {whereOf(r)}
                                            <span className="ml-4 opacity-60">
                                                ({r})
                                            </span>
                                        </td>
                                        {columns.map((c) => {
                                            const parts = cellParts(
                                                show,
                                                c,
                                                r,
                                                shown,
                                                names,
                                                drillOf,
                                                lookOfCue,
                                            );
                                            const cell = { col: c.key, row: r };
                                            return (
                                                <td
                                                    key={c.key}
                                                    data-testid={`cue-sheet-cell-${c.key}-${r}`}
                                                    onPointerDown={(e) => {
                                                        cellPress(
                                                            cell,
                                                            e.shiftKey,
                                                        );
                                                    }}
                                                    onPointerEnter={() => {
                                                        if (dragging.current)
                                                            setSel((s) =>
                                                                s
                                                                    ? {
                                                                          a: s.a,
                                                                          b: cell,
                                                                      }
                                                                    : s,
                                                            );
                                                    }}
                                                    className={clsx(
                                                        "border-stroke min-w-96 cursor-pointer border-b px-8 py-4 align-top",
                                                        selKeys.has(
                                                            `${c.key}|${r}`,
                                                        )
                                                            ? "bg-accent/15 ring-accent ring-1 ring-inset"
                                                            : "hover:bg-accent/5",
                                                    )}
                                                >
                                                    {parts.length === 0 ? (
                                                        <span className="text-text-disabled">
                                                            ·
                                                        </span>
                                                    ) : (
                                                        parts.map((p) => (
                                                            <div
                                                                key={p.type}
                                                                {...(p.mode ===
                                                                "carried"
                                                                    ? {
                                                                          "data-why":
                                                                              "",
                                                                      }
                                                                    : {})}
                                                                className={clsx(
                                                                    "flex flex-wrap items-center gap-4 whitespace-nowrap",
                                                                    p.mode ===
                                                                        "change" &&
                                                                        clsx(
                                                                            "font-semibold",
                                                                            TYPE_TEXT[
                                                                                p
                                                                                    .type
                                                                            ],
                                                                        ),
                                                                    p.mode ===
                                                                        "carried" &&
                                                                        "text-text-subtitle opacity-60 hover:opacity-100",
                                                                    p.mode ===
                                                                        "return" &&
                                                                        "text-text-subtitle italic",
                                                                )}
                                                            >
                                                                {shown ===
                                                                    "all" && (
                                                                    <span
                                                                        className={clsx(
                                                                            "size-6 shrink-0 rounded-full",
                                                                            TYPE_DOT[
                                                                                p
                                                                                    .type
                                                                            ],
                                                                        )}
                                                                    />
                                                                )}
                                                                {p.look && (
                                                                    <span className="bg-red/15 text-red rounded-full px-6 font-semibold">
                                                                        {p.look}
                                                                    </span>
                                                                )}
                                                                <span
                                                                    className={clsx(
                                                                        p.momentary !==
                                                                            null &&
                                                                            "rounded-4 border border-dashed border-current px-2",
                                                                    )}
                                                                >
                                                                    {p.mode ===
                                                                        "return" &&
                                                                        "↺ back to "}
                                                                    {p.main}
                                                                    {p.momentary !==
                                                                        null &&
                                                                        ` ×${p.momentary} ↺`}
                                                                </span>
                                                                {p.others && (
                                                                    <span className="text-yellow text-sub font-normal">
                                                                        ·{" "}
                                                                        {
                                                                            p.others
                                                                        }
                                                                    </span>
                                                                )}
                                                            </div>
                                                        ))
                                                    )}
                                                </td>
                                            );
                                        })}
                                    </tr>,
                                );
                                return out;
                            })}
                        </tbody>
                    </table>
                    <div className="text-sub text-text-subtitle flex items-center gap-8 p-8">
                        Add a row at count
                        <Input
                            data-testid="cue-sheet-add-row"
                            type="number"
                            min={0}
                            max={show.beatIds.length - 1}
                            value={addAt}
                            onChange={(e) => setAddAt(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key !== "Enter") return;
                                const c = Number(addAt);
                                if (
                                    !Number.isInteger(c) ||
                                    c < 0 ||
                                    c >= show.beatIds.length
                                )
                                    return;
                                setExtraRows((x) => [...x, c]);
                                if (columns[0])
                                    setSel({
                                        a: { col: columns[0].key, row: c },
                                        b: { col: columns[0].key, row: c },
                                    });
                                setAddAt("");
                            }}
                            className="h-26 w-80"
                            placeholder="13"
                        />
                        <span>
                            (0–{show.beatIds.length - 1}; Enter adds it)
                        </span>
                    </div>
                    {why && whyCol && (
                        <div
                            data-testid="cue-sheet-why"
                            className="border-accent mx-8 mb-8 border-l-2 px-8 py-4"
                        >
                            <div className="font-semibold">
                                Why {whyCol.name}{" "}
                                {TYPE_NAME[why.type].toLowerCase()} at{" "}
                                {whereOf(why.row)}
                            </div>
                            {whyRows.map((l, i) => (
                                <div key={i} className="text-sub">
                                    <span className="font-medium">
                                        {l.value}
                                    </span>{" "}
                                    for {l.who} ← {l.because}
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* the side panel */}
                <div className="flex w-280 shrink-0 flex-col gap-8 overflow-y-auto">
                    <div className="bg-modal border-stroke rounded-6 flex flex-col gap-8 border p-12">
                        {selected.length === 0 ? (
                            <div className="text-sub text-text-subtitle">
                                Pick a cell, or drag or shift-click across cells
                                to set many at once. Click a dim value to see
                                why; click a column name to select its
                                performers.
                            </div>
                        ) : (
                            <>
                                <div>
                                    <div className="font-semibold">
                                        {selected.length > 1
                                            ? `${selected.length} cells`
                                            : "Cell"}
                                    </div>
                                    <div className="text-sub text-text-subtitle">
                                        {selCols.map((c) => c.name).join(", ")}{" "}
                                        · {selIds.length} performers
                                        <br />
                                        at {selRows.map(whereOf).join(", ")}
                                    </div>
                                </div>
                                {shown === "all" && (
                                    <div className="flex flex-wrap gap-4">
                                        {SHEET_TYPES.map((ty) => (
                                            <button
                                                key={ty}
                                                type="button"
                                                className={chip(
                                                    writeType === ty,
                                                )}
                                                onClick={() => setWriteType(ty)}
                                            >
                                                {TYPE_NAME[ty]}
                                            </button>
                                        ))}
                                    </div>
                                )}
                                <div className="text-sub text-text-subtitle font-medium">
                                    Set {TYPE_NAME[typeOfEdit].toLowerCase()}
                                </div>
                                {groupsOfOptions.map(({ group, options }) => (
                                    <div key={group}>
                                        {group && (
                                            <div className="text-sub text-text-subtitle mb-2">
                                                {group}
                                            </div>
                                        )}
                                        <div className="flex flex-wrap gap-4">
                                            {options.map((o) => (
                                                <button
                                                    key={o.label}
                                                    type="button"
                                                    data-testid={`cue-sheet-set-${o.label}`}
                                                    className={chip(false)}
                                                    onClick={() =>
                                                        write([{ set: o.set }])
                                                    }
                                                >
                                                    {o.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                                <div className="flex flex-wrap items-center gap-4">
                                    <button
                                        type="button"
                                        className={chip(length === null)}
                                        onClick={() => setLength(null)}
                                    >
                                        Hold until changed
                                    </button>
                                    <button
                                        type="button"
                                        className={chip(length !== null)}
                                        onClick={() => setLength(length ?? 4)}
                                    >
                                        Come back after
                                    </button>
                                    {length !== null && (
                                        <span className="text-sub flex items-center gap-4">
                                            <Input
                                                type="number"
                                                min={1}
                                                value={length}
                                                onChange={(e) =>
                                                    setLength(
                                                        Math.max(
                                                            1,
                                                            Math.round(
                                                                Number(
                                                                    e.target
                                                                        .value,
                                                                ) || 1,
                                                            ),
                                                        ),
                                                    )
                                                }
                                                className="h-26 w-60"
                                            />
                                            counts
                                        </span>
                                    )}
                                </div>
                                {length !== null &&
                                    typeOfEdit !== "equipment" && (
                                        <div className="text-sub text-text-subtitle">
                                            Facing and Visible are lasting only
                                            in this build: this writes a second
                                            cue {length} counts later that puts
                                            each performer back.
                                        </div>
                                    )}
                                <button
                                    type="button"
                                    data-testid="cue-sheet-clear"
                                    className={`${getButtonClassName({ variant: "secondary", size: "compact" })} text-sub`}
                                    onClick={clearHere}
                                >
                                    <ArrowCounterClockwiseIcon size={16} />
                                    Clear changes here
                                </button>
                            </>
                        )}
                    </div>
                    <div className="bg-modal border-stroke rounded-6 flex flex-col gap-8 border p-12">
                        <div className="font-semibold">Looks</div>
                        <div className="text-sub text-text-subtitle">
                            In memory only. Applying one writes real cues for
                            every type it sets; cells show its name.
                        </div>
                        {LOOKS.map((look) => (
                            <div
                                key={look.name}
                                className="flex items-center justify-between gap-8"
                            >
                                <div>
                                    <span className="bg-red/15 text-red text-sub rounded-full px-6 font-semibold">
                                        {look.name}
                                    </span>
                                    <span className="text-sub text-text-subtitle ml-4">
                                        {look.summary}
                                    </span>
                                </div>
                                <button
                                    type="button"
                                    disabled={selected.length === 0}
                                    className={chip(false)}
                                    onClick={() => write(look.parts, look.name)}
                                >
                                    Apply
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}
