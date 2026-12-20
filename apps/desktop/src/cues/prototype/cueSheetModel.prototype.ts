/**
 * PROTOTYPE, throw away: cue sheet; question: does a tracking sheet with groupings beat lanes for
 * authoring cues?
 *
 * The sheet's pure model: columns from the show's groupings, rows of counts, what each cell shows
 * (read from the real compiled cues), and the writes (through the real planners, gathered in a
 * draft so a whole multi-cell edit is one `CueEdit`, which is one undo step). Dev-only; the words
 * are hard-coded English where the app has no key (see `CueSheet.prototype.tsx`).
 */
import {
    equipmentCatalog,
    facingAt,
    traceCue,
    visibleAt,
    whoHasValue,
    VISIBLE_OFF,
    type CueSegment,
    type CueTrace,
} from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import type { CueEdit } from "@/hooks/queries/useCues";
import { getSectionObjectByName, FAMILIES } from "@/global/classes/Sections";
import type Marcher from "@/global/classes/Marcher";
import type { EditorCues } from "../useShowCues";
import {
    planEquipmentSet,
    equipmentValueOfChoice,
    editedPerformers,
    type EquipmentChoice,
    type EquipmentSet,
} from "../equipment";
import {
    planFacingSet,
    directionOf,
    facingValueOf,
    type FacingChoice,
} from "../facing";
import { planVisibleSet } from "../visible";
import { describePerformers, type LabelWords } from "../cueLabel";

export type SheetType = "equipment" | "facing" | "visible";
export const SHEET_TYPES: readonly SheetType[] = [
    "equipment",
    "facing",
    "visible",
];
export type ShownType = SheetType | "all";
export type ColumnMode = "families" | "sections" | "tags" | "performers";

/** Whether marcher `id` takes cues of `type`: props take Facing and Visible, never Equipment */
export const takes = (
    show: Pick<EditorCues, "propIds">,
    id: number,
    type: SheetType,
): boolean => type !== "equipment" || !show.propIds.has(id);

// ---------- columns ----------

export interface SheetColumn {
    readonly key: string;
    readonly name: string;
    /** A second line under the name ("section", "family · 3 sections") */
    readonly kind: string;
    readonly ids: readonly number[];
    /** The band above the column (a family, a section) */
    readonly band?: string;
}

export interface SheetGroupings {
    readonly performers: readonly Marcher[];
    readonly props: readonly { readonly id: number; readonly name: string }[];
    readonly tags: readonly {
        readonly id: number;
        readonly name: string;
        readonly ids: readonly number[];
    }[];
    /** A section's shown name */
    readonly sectionName: (section: string) => string;
}

const familyOf = (section: string) =>
    getSectionObjectByName(section).family.name;

/** The show's sections in score order (family, then section) */
export function sectionsInOrder(performers: readonly Marcher[]): string[] {
    const sections = [...new Set(performers.map((m) => m.section))];
    return sections.sort((a, b) =>
        getSectionObjectByName(a).compareTo(getSectionObjectByName(b)),
    );
}

const byDrill = (a: Marcher, b: Marcher) =>
    a.drill_prefix.localeCompare(b.drill_prefix) ||
    a.drill_order - b.drill_order;

export function sheetColumns(
    g: SheetGroupings,
    mode: ColumnMode,
    open: Readonly<Record<string, boolean>>,
): SheetColumn[] {
    const idsOf = (section: string) =>
        g.performers
            .filter((m) => m.section === section)
            .sort(byDrill)
            .map((m) => m.id);
    const sectionCol = (s: string, band?: string): SheetColumn => ({
        key: `s:${s}`,
        name: g.sectionName(s),
        kind: "section",
        ids: idsOf(s),
        band,
    });
    const propCols = g.props.map(
        (p): SheetColumn => ({
            key: `p:${p.id}`,
            name: p.name,
            kind: "prop",
            ids: [p.id],
            band: "Props",
        }),
    );
    const sections = sectionsInOrder(g.performers);
    if (mode === "sections")
        return [...sections.map((s) => sectionCol(s)), ...propCols];
    if (mode === "tags")
        return g.tags.map((tag) => ({
            key: `t:${tag.id}`,
            name: tag.name,
            kind: "tag",
            ids: tag.ids,
        }));
    if (mode === "performers")
        return [
            ...[...g.performers]
                .sort(
                    (a, b) =>
                        getSectionObjectByName(a.section).compareTo(
                            getSectionObjectByName(b.section),
                        ) || byDrill(a, b),
                )
                .map(
                    (m): SheetColumn => ({
                        key: `h:${m.id}`,
                        name: m.drill_number,
                        kind: "performer",
                        ids: [m.id],
                        band: g.sectionName(m.section),
                    }),
                ),
            ...propCols,
        ];
    // families: an open family shows its sections, a closed one is one column
    const out: SheetColumn[] = [];
    const families = Object.values(FAMILIES).map((f) => f.name);
    for (const family of families) {
        const secs = sections.filter((s) => familyOf(s) === family);
        if (secs.length === 0) continue;
        if (open[family] !== false)
            for (const s of secs) out.push(sectionCol(s, family));
        else
            out.push({
                key: `f:${family}`,
                name: family,
                kind: `family · ${secs.length} section${secs.length > 1 ? "s" : ""}`,
                ids: secs.flatMap(idsOf),
                band: family,
            });
    }
    return [...out, ...propCols];
}

// ---------- rows ----------

export interface CountWhere {
    readonly page: string;
    readonly ct: number;
}

/** Where each compile count is: its page and count in the page */
export function countPlaces(
    pages: readonly { name: string; beats: readonly { id: number }[] }[],
    show: Pick<EditorCues, "countOfBeat">,
): Map<number, CountWhere> {
    const out = new Map<number, CountWhere>();
    for (const page of pages)
        page.beats.forEach((b, i) => {
            const c = show.countOfBeat.get(b.id);
            if (c !== undefined && !out.has(c))
                out.set(c, { page: page.name, ct: i + 1 });
        });
    return out;
}

const typesOf = (shown: ShownType): readonly SheetType[] =>
    shown === "all" ? SHEET_TYPES : [shown];

/**
 * The sheet's rows: page starts, every count where a cue of the shown type starts, every count
 * where a momentary one ends, and the rows added by hand.
 */
export function sheetRows(
    show: EditorCues,
    shown: ShownType,
    pageStarts: readonly number[],
    extra: readonly number[],
): number[] {
    const last = show.beatIds.length - 1;
    const rows = new Set<number>(pageStarts);
    const types = typesOf(shown);
    for (const cue of show.cues) {
        if (!types.includes(cue.type as SheetType)) continue;
        const c = show.countOfBeat.get(cue.beatId);
        if (c === undefined) continue;
        rows.add(c);
        if (cue.length !== null && c + cue.length <= last)
            rows.add(c + cue.length);
    }
    for (const r of extra) if (r >= 0 && r <= last) rows.add(r);
    return [...rows].sort((a, b) => a - b);
}

// ---------- cells ----------

export interface ValueNames {
    equipment: (value: string | null) => string;
    facing: (degrees: number) => string;
    visible: (value: string | null) => string;
}

interface PerformerState {
    readonly id: number;
    readonly text: string;
    readonly cueId: number | null;
    readonly startsHere: boolean;
    readonly momentary: number | null;
    readonly returnsHere: boolean;
}

const segmentAt = (segs: readonly CueSegment[], c: number) =>
    segs.find((s) => s.from <= c && c < s.to) ?? segs[segs.length - 1];

function stateAt(
    show: EditorCues,
    id: number,
    type: SheetType,
    c: number,
    names: ValueNames,
): PerformerState {
    const segs = show.compiled.segments(id, type);
    const seg = segmentAt(segs, c);
    const text =
        type === "facing"
            ? names.facing(seg?.degrees ?? facingAt(show.compiled, id, c))
            : type === "visible"
              ? names.visible(
                    visibleAt(show.compiled, id, c) ? null : VISIBLE_OFF,
                )
              : names.equipment(seg?.value ?? null);
    const cue =
        seg?.cueId != null
            ? show.cues.find((q) => q.id === seg.cueId)
            : undefined;
    const startsHere = !!cue && show.countOfBeat.get(cue.beatId) === c;
    const returnsHere =
        !startsHere && segs.some((s) => s.kind === "momentary" && s.to === c);
    return {
        id,
        text,
        cueId: cue?.id ?? null,
        startsHere,
        momentary: seg?.kind === "momentary" ? (cue?.length ?? null) : null,
        returnsHere,
    };
}

export interface CellPart {
    readonly type: SheetType;
    readonly mode: "change" | "carried" | "return";
    /** The most common value */
    readonly main: string;
    /** The others: "T1, T2: Back" or "3: Back" */
    readonly others: string | null;
    readonly momentary: number | null;
    /** A look that wrote the change, from the in-memory map */
    readonly look: string | null;
}

export function cellParts(
    show: EditorCues,
    col: SheetColumn,
    c: number,
    shown: ShownType,
    names: ValueNames,
    drillOf: (id: number) => string,
    lookOfCue: ReadonlyMap<number, string>,
): CellPart[] {
    const out: CellPart[] = [];
    for (const type of typesOf(shown)) {
        const ids = col.ids.filter((id) => takes(show, id, type));
        if (ids.length === 0) continue;
        const states = ids.map((id) => stateAt(show, id, type, c, names));
        const changed = states.some((s) => s.startsHere);
        const returned = !changed && states.some((s) => s.returnsHere);
        const mode = changed ? "change" : returned ? "return" : "carried";
        if (shown === "all" && mode === "carried") continue;
        const groups = new Map<string, number[]>();
        for (const s of states)
            groups.set(s.text, [...(groups.get(s.text) ?? []), s.id]);
        const sorted = [...groups].sort((a, b) => b[1].length - a[1].length);
        const others = sorted
            .slice(1)
            .map(
                ([v, who]) =>
                    `${who.length <= 2 ? who.map(drillOf).join(", ") : who.length}: ${v}`,
            )
            .join("; ");
        const mom = states.find((s) => s.startsHere && s.momentary !== null);
        const lookCue = states.find(
            (s) => s.startsHere && s.cueId !== null && lookOfCue.has(s.cueId),
        );
        out.push({
            type,
            mode,
            main: sorted[0][0],
            others: others || null,
            momentary: mom?.momentary ?? null,
            look: lookCue ? lookOfCue.get(lookCue.cueId!)! : null,
        });
    }
    return out;
}

// ---------- why ----------

export interface WhyLine {
    readonly value: string;
    readonly who: string;
    readonly because: string;
}

function defaultWords(trace: CueTrace): string {
    const d = trace.default;
    if (!d) return "the default";
    switch (d.source) {
        case "library":
            return "the show default";
        case "section_equipment":
            return `the ${d.section ?? ""} section's usual equipment (default)`;
        case "equipment_fallback":
            return `the usual equipment for a section named ${d.section ?? ""} (default)`;
        case "marcher_carries":
            return "what they usually carry (default)";
        case "section_facing":
            return "their section's default facing";
        default:
            return `the default (${d.source})`;
    }
}

/** Where each value in `col` at `c` comes from: the winning cue, or the default and its source */
export function whyLines(
    show: EditorCues,
    col: SheetColumn,
    c: number,
    type: SheetType,
    names: ValueNames,
    drillOf: (id: number) => string,
    whereOf: (count: number) => string,
    cueName: (cue: DatabaseCue) => string,
    lookOfCue: ReadonlyMap<number, string>,
): WhyLine[] {
    const groups = new Map<string, { value: string; ids: number[] }>();
    for (const id of col.ids.filter((i) => takes(show, i, type))) {
        const trace = traceCue(show.compiled, id, type, c);
        const value = stateAt(show, id, type, c, names).text;
        let because: string;
        if (trace.winner !== null) {
            const cue = show.cues.find((q) => q.id === trace.winner);
            const at = cue ? show.countOfBeat.get(cue.beatId) : undefined;
            const look = lookOfCue.get(trace.winner);
            because = cue
                ? `${look ? `look “${look}” · ` : ""}cue “${cueName(cue)}” at ${at === undefined ? "?" : whereOf(at)}${cue.length !== null ? ` (for ${cue.length} counts)` : ""}`
                : `cue ${trace.winner}`;
            if (trace.beaten.length > 0)
                because += ` · after ${trace.beaten.length} earlier cue${trace.beaten.length > 1 ? "s" : ""}`;
        } else because = defaultWords(trace);
        const key = `${value}|${because}`;
        const g = groups.get(key) ?? { value, ids: [] };
        g.ids.push(id);
        groups.set(key, g);
    }
    return [...groups].map(([key, g]) => ({
        value: g.value,
        who: g.ids.map(drillOf).join(", "),
        because: key.slice(key.indexOf("|") + 1),
    }));
}

// ---------- writes ----------

/**
 * The cues as a multi-cell edit leaves them: each planner reads the draft, so the plans of
 * several cells and types build on each other, then `toEdit` is the one edit they make together.
 * New cues get large ids so the planners take them as the newest.
 */
export class CueDraft {
    private readonly orig: Map<number, DatabaseCue>;
    cues: DatabaseCue[];
    private next = 1_000_000_000;

    constructor(cues: readonly DatabaseCue[]) {
        this.orig = new Map(cues.map((c) => [c.id, c]));
        this.cues = cues.map((c) => ({ ...c, marcherIds: [...c.marcherIds] }));
    }

    apply(plan: EquipmentSet) {
        const del = new Set(plan.deletedCueIds);
        this.cues = this.cues.filter((c) => !del.has(c.id));
        for (const m of plan.modifiedCues) {
            const c = this.cues.find((x) => x.id === m.id);
            if (!c) continue;
            for (const [k, v] of Object.entries(m))
                if (k !== "id" && v !== undefined)
                    (c as unknown as Record<string, unknown>)[k] =
                        k === "marcherIds"
                            ? [...(v as number[])].sort((a, b) => a - b)
                            : v;
        }
        for (const n of plan.newCues)
            this.cues.push({
                id: this.next++,
                type: n.type,
                beatId: n.beatId,
                value: n.value,
                settings: n.settings ?? {},
                length: n.length ?? null,
                transition: n.transition ?? null,
                marcherIds: [...n.marcherIds].sort((a, b) => a - b),
                label: n.label ?? null,
                notes: n.notes ?? null,
                createdAt: "",
                updatedAt: "",
            });
    }

    /** Removes `ids` from the cues of `types` on `beatId`; a cue left with nobody is deleted */
    clear(types: readonly string[], beatId: number, ids: readonly number[]) {
        for (const cue of [...this.cues]) {
            if (!types.includes(cue.type) || cue.beatId !== beatId) continue;
            const rest = editedPerformers(cue, ids, "remove");
            if (rest === null) continue;
            if (rest.length === 0)
                this.cues = this.cues.filter((c) => c !== cue);
            else cue.marcherIds = rest;
        }
    }

    toEdit(relabel: (ids: readonly number[]) => string | null): CueEdit {
        const ids = new Set(this.cues.map((c) => c.id));
        const deletedCueIds = [...this.orig.keys()].filter(
            (id) => !ids.has(id),
        );
        const modifiedCues = this.cues
            .filter((c) => this.orig.has(c.id))
            .flatMap((c) => {
                const o = this.orig.get(c.id)!;
                const same =
                    o.beatId === c.beatId &&
                    o.value === c.value &&
                    o.length === c.length &&
                    o.transition === c.transition &&
                    o.label === c.label &&
                    JSON.stringify(o.settings) === JSON.stringify(c.settings) &&
                    o.marcherIds.join() === c.marcherIds.join();
                if (same) return [];
                const performersChanged =
                    o.marcherIds.join() !== c.marcherIds.join();
                return [
                    {
                        id: c.id,
                        beatId: c.beatId,
                        value: c.value,
                        settings: c.settings,
                        length: c.length,
                        transition: c.transition,
                        marcherIds: c.marcherIds,
                        label:
                            performersChanged && c.label === o.label
                                ? relabel(c.marcherIds)
                                : c.label,
                    },
                ];
            });
        const newCues = this.cues
            .filter((c) => !this.orig.has(c.id))
            .map((c) => ({
                type: c.type,
                beatId: c.beatId,
                value: c.value,
                settings: c.settings,
                length: c.length,
                transition: c.transition,
                marcherIds: c.marcherIds,
                label: c.label,
            }));
        return { deletedCueIds, modifiedCues, newCues };
    }

    /** Ids of the draft's cues of `type` on `beatId` with `value` that hold any of `ids` */
    cuesWith(type: string, beatId: number, value: string, ids: number[]) {
        return this.cues.filter(
            (c) =>
                c.type === type &&
                c.beatId === beatId &&
                c.value === value &&
                c.marcherIds.some((id) => ids.includes(id)),
        );
    }
}

/** What one write sets */
export type SheetSet =
    | { readonly type: "equipment"; readonly choice: EquipmentChoice }
    | { readonly type: "facing"; readonly choice: FacingChoice }
    | { readonly type: "visible"; readonly on: boolean };

/** The value a set stores, to find its cues again (looks) */
export const storedValueOf = (set: SheetSet): string =>
    set.type === "equipment"
        ? equipmentValueOfChoice(set.choice)
        : set.type === "facing"
          ? facingValueOf(set.choice).value
          : set.on
            ? "builtin:visible.on"
            : VISIBLE_OFF;

export interface WriteContext {
    readonly show: EditorCues;
    readonly words: LabelWords;
    /** Plural item names for labels ("Rifles"), by catalog item id */
    readonly pluralOf: (itemId: string) => string;
}

const relabelIn = (ctx: WriteContext) => (ids: readonly number[]) =>
    describePerformers({ ids, marchers: ctx.show.marchers, words: ctx.words });

/** A cue's label for `ids` at count `c`, the way the field menu labels it */
const labelAt = (ctx: WriteContext, c: number) => (ids: readonly number[]) =>
    describePerformers({
        ids,
        marchers: ctx.show.marchers,
        words: ctx.words,
        holders: equipmentCatalog().map((item) => ({
            name: ctx.pluralOf(item.id),
            ids: whoHasValue(ctx.show.compiled, "equipment", item.id, c),
        })),
    });

/** Facing or Visible choice that puts `id` back to what it had at `c` before the edit */
function backTo(
    show: EditorCues,
    type: "facing" | "visible",
    id: number,
    c: number,
): SheetSet {
    if (type === "visible")
        return { type, on: visibleAt(show.compiled, id, c) };
    const deg = facingAt(show.compiled, id, c);
    const dir = directionOf(deg);
    return {
        type,
        choice: dir ? { kind: dir } : { kind: "angle", degrees: deg },
    };
}

const setKey = (s: SheetSet) => JSON.stringify(s);

/**
 * Writes `set` at count `c` for `ids` into `draft` through the real planners. `length` makes it
 * momentary: Equipment stores the length (the compile brings the value back); Facing and Visible
 * are lasting only in this build, so they get a second lasting cue at `c + length` that puts each
 * performer back to what they had there before the edit.
 */
export function writeSet(
    ctx: WriteContext,
    draft: CueDraft,
    set: SheetSet,
    c: number,
    ids: readonly number[],
    length: number | null,
) {
    const { show } = ctx;
    const who = ids.filter((id) => takes(show, id, set.type));
    const beatId = show.beatIds[c];
    if (who.length === 0 || beatId === undefined) return;
    const common = {
        cues: draft.cues,
        marcherIds: who,
        beatId,
        labelFor: labelAt(ctx, c),
        relabelFor: relabelIn(ctx),
    };
    if (set.type === "equipment") {
        draft.apply(
            planEquipmentSet({ ...common, choice: set.choice, length }),
        );
        return;
    }
    // the values to come back to, read before this write
    const back =
        length !== null && show.beatIds[c + length] !== undefined
            ? who.map((id) => ({
                  id,
                  set: backTo(show, set.type, id, c + length),
              }))
            : [];
    draft.apply(
        set.type === "facing"
            ? planFacingSet({ ...common, choice: set.choice })
            : planVisibleSet({ ...common, on: set.on }),
    );
    if (length === null) return;
    const byValue = new Map<string, number[]>();
    for (const b of back)
        byValue.set(setKey(b.set), [
            ...(byValue.get(setKey(b.set)) ?? []),
            b.id,
        ]);
    for (const [key, group] of byValue)
        writeSet(
            ctx,
            draft,
            JSON.parse(key) as SheetSet,
            c + length,
            group,
            null,
        );
}

/** Section family name of a performer ("Guard"), for looks that set one family */
export const familyOfPerformer = (m: Pick<Marcher, "section">) =>
    familyOf(m.section);
