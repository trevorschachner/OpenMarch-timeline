import { SHOW_START_BEAT } from "./timeMap";

/**
 * Ripples: a move whose performers leave one after another. Nothing about a ripple is stored but
 * the counts each performer leaves and arrives on (its rows walk their whole path in their own
 * counts, spec R-5′), so everything here is read back from those: who goes when, how far apart
 * they leave, and how long each moves. Pure.
 *
 * Beats are moments, the starts of counts. Counts are said as they are taught: a performer leaving
 * with the page leaves on 1, and one moving 4 counts arrives on 5.
 */

/** How a ripple's performers follow each other */
export interface RippleTiming {
    /** The beat the first one leaves on */
    readonly start: number;
    /** Counts between one leaving and the next; 0 sends everyone together */
    readonly gap: number;
    /** Counts each one moves */
    readonly counts: number;
}

/** What a new ripple starts with: one count apart, four counts each */
export const DEFAULT_RIPPLE = { gap: 1, counts: 4 } as const;

export const MAX_RIPPLE_GAP = 16;
export const MAX_RIPPLE_COUNTS = 64;

/** The counts one performer moves over, `[start, end)` */
export interface RippleWindow {
    readonly start: number;
    readonly end: number;
}

/** The moment a page's first count starts, for the page box `box` (beat 0 has no length) */
export const firstCount = (box: { readonly start: number }): number =>
    Math.max(box.start, SHOW_START_BEAT);

/** The count of the page `box` the moment `beat` starts, as it is taught: 1 with the page */
export const taughtCount = (
    beat: number,
    box: { readonly start: number },
): number => beat - firstCount(box) + 1;

/**
 * The count of the page it falls in that the moment `beat` starts, among the page boxes `boxes` in
 * show order: a performer leaving with page 3 leaves on 1, and one before it on the last counts of
 * page 2. Past the last page the counts go on.
 */
export const countOn = (
    beat: number,
    boxes: readonly RippleWindow[],
): number => {
    const box =
        boxes.find((b) => beat >= firstCount(b) && beat < b.end) ??
        boxes[boxes.length - 1];
    return box ? taughtCount(beat, box) : beat;
};

/** Each performer's counts; those in one step of `order` go together. */
export function rippleWindows(
    order: readonly (readonly number[])[],
    { start, gap, counts }: RippleTiming,
): Map<number, RippleWindow> {
    const out = new Map<number, RippleWindow>();
    order.forEach((step, i) => {
        const leave = start + i * gap;
        for (const id of step)
            out.set(id, { start: leave, end: leave + counts });
    });
    return out;
}

/**
 * Who leaves together: `steps` as they are (`null`), or `together` performers at a time, taken from
 * them in order, the last with whoever is left.
 */
export const groupsOf = (
    steps: readonly (readonly number[])[],
    together: number | null,
): readonly (readonly number[])[] => {
    if (together === null) return steps;
    const ids = steps.flat();
    return Array.from({ length: Math.ceil(ids.length / together) }, (_, i) =>
        ids.slice(i * together, (i + 1) * together),
    );
};

/** How many leave at a time in `order`, the last few aside; `null` where it differs */
export function atATime(order: readonly (readonly number[])[]): number | null {
    const sizes = order.map((step) => step.length);
    const last = sizes.pop();
    if (last === undefined) return null;
    const all = sameOf(sizes);
    if (sizes.length === 0) return last;
    return all !== null && last <= all ? all : null;
}

/** `steps` with its performers dealt out again at random, as many in each step as before */
export function shuffleSteps(
    steps: readonly (readonly number[])[],
    random: () => number = Math.random,
): number[][] {
    const ids = steps.flat();
    for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    }
    let from = 0;
    return steps.map((step) => ids.slice(from, (from += step.length)));
}

/** What `values` all are, or `null` where they differ */
export const sameOf = (values: readonly number[]): number | null =>
    values.length > 0 && values.every((v) => v === values[0])
        ? values[0]!
        : null;

/** A ripple as its rows tell it */
export interface ReadRipple {
    /** Who leaves together, in the order they leave */
    readonly order: readonly (readonly number[])[];
    /** The counts each performer moves over */
    readonly windows: ReadonlyMap<number, RippleWindow>;
    readonly start: number;
    readonly end: number;
    /** Counts apart, or `null` where they differ */
    readonly gap: number | null;
    /** Counts each one moves, or `null` where they differ */
    readonly counts: number | null;
}

/** Reads a ripple back from its performers' counts; `null` with nobody in it. */
export function readRipple(
    rows: readonly (RippleWindow & { readonly marcherId: number })[],
): ReadRipple | null {
    if (rows.length === 0) return null;
    const steps = new Map<number, number[]>();
    for (const row of [...rows].sort(
        (a, b) => a.start - b.start || a.marcherId - b.marcherId,
    ))
        steps.set(row.start, [...(steps.get(row.start) ?? []), row.marcherId]);
    const starts = [...steps.keys()];
    return {
        order: [...steps.values()],
        windows: new Map(
            rows.map((r) => [r.marcherId, { start: r.start, end: r.end }]),
        ),
        start: starts[0]!,
        end: Math.max(...rows.map((r) => r.end)),
        gap:
            starts.length === 1
                ? 0
                : sameOf(starts.slice(1).map((s, i) => s - starts[i]!)),
        counts: sameOf(rows.map((r) => r.end - r.start)),
    };
}

/** One of the show's rows, as `ripplePages` reads it */
export interface PagedRow extends RippleWindow {
    readonly marcherId: number;
    readonly timelineId: number;
    /** It walks its whole path in its own counts, as in a ripple */
    readonly whole: boolean;
}

const meet = (a: RippleWindow, b: RippleWindow): boolean =>
    a.start < b.end && b.start < a.end;

const sameRange = (a: RippleWindow, b: RippleWindow): boolean =>
    a.start === b.start && a.end === b.end;

/** Who leaves first in a ripple: of those leaving together, the one who takes longest */
const leadOf = (rows: readonly PagedRow[]): PagedRow =>
    rows.reduce((lead, r) =>
        r.start < lead.start || (r.start === lead.start && r.end > lead.end)
            ? r
            : lead,
    );

/**
 * The page each ripple is on, as an index into `boxes`, by timeline id. `rows` holds the ripples'
 * rows and every other row of their performers.
 *
 * A ripple is on one page, whoever is in it: the last to leave may only go after the flag. So the
 * page is read from the first to leave, of the pages it moves over the one whose first count it
 * leaves nearest to, the earlier of two as near. A page anyone in it has a page's own move on is
 * another page, and so is one an earlier ripple of theirs is on. When that leaves no page, it is
 * one anyone in the ripple moves over, and else one the first moves over. A ripple wholly past the
 * last page is on none.
 */
export function ripplePages(
    rows: readonly PagedRow[],
    boxes: readonly RippleWindow[],
): Map<number, number> {
    const ripples = new Map<number, PagedRow[]>();
    const others = new Map<number, RippleWindow[]>();
    for (const row of rows) {
        const [into, key] = row.whole
            ? [ripples as Map<number, RippleWindow[]>, row.timelineId]
            : [others, row.marcherId];
        const list = into.get(key);
        if (list) list.push(row);
        else into.set(key, [row]);
    }
    const inOrder = [...ripples]
        .map(([timelineId, own]) => ({ timelineId, own, lead: leadOf(own) }))
        .sort(
            (a, b) =>
                a.lead.start - b.lead.start || a.timelineId - b.timelineId,
        );
    /** The last page each performer has rippled on so far */
    const reached = new Map<number, number>();
    const out = new Map<number, number>();
    for (const { timelineId, own, lead } of inOrder) {
        const after = Math.max(
            -1,
            ...own.map((r) => reached.get(r.marcherId) ?? -1),
        );
        const indexes = boxes.map((_, i) => i);
        const free = indexes.filter(
            (i) =>
                i > after &&
                !own.some((r) =>
                    others
                        .get(r.marcherId)
                        ?.some((o) => sameRange(o, boxes[i]!)),
                ),
        );
        const leads = (i: number) => meet(lead, boxes[i]!);
        const choices = [
            free.filter(leads),
            free.filter((i) => own.some((r) => meet(r, boxes[i]!))),
            indexes.filter(leads),
        ].find((list) => list.length > 0);
        if (!choices) continue;
        const away = (i: number) =>
            Math.abs(firstCount(boxes[i]!) - lead.start);
        const page = choices.reduce((best, i) =>
            away(i) < away(best) ? i : best,
        );
        out.set(timelineId, page);
        for (const r of own)
            reached.set(
                r.marcherId,
                Math.max(page, reached.get(r.marcherId) ?? -1),
            );
    }
    return out;
}

/** One of the show's rows with its layer, as `missedArrival` reads it */
export interface LayeredPagedRow extends PagedRow {
    readonly layer: number;
}

/**
 * The first ripple row that keeps its performer from ever getting where a later move of theirs
 * goes, and that move: the ripple is still running when the move ends, so it takes them on to its
 * own page's spot instead. `null` when everyone gets everywhere. `rows` are as for `ripplePages`,
 * whose answer for them is `pages`.
 */
export function missedArrival<T extends LayeredPagedRow>(
    rows: readonly T[],
    boxes: readonly RippleWindow[],
    pages: ReadonlyMap<number, number> = ripplePages(rows, boxes),
): { ripple: T; missed: T } | null {
    const byMarcher = new Map<number, T[]>();
    for (const row of rows) {
        const own = byMarcher.get(row.marcherId);
        if (own) own.push(row);
        else byMarcher.set(row.marcherId, [row]);
    }
    for (const ripple of rows) {
        const page = ripple.whole ? pages.get(ripple.timelineId) : undefined;
        if (page === undefined || ripple.end <= boxes[page]!.end) continue;
        const missed = byMarcher.get(ripple.marcherId)!.find(
            (o) =>
                o !== ripple &&
                meet(o, ripple) &&
                o.end > boxes[page]!.end &&
                (o.end < ripple.end ||
                    (o.end === ripple.end && o.layer < ripple.layer)) &&
                // An earlier page's ripple is what this one takes over from
                !(o.whole && (pages.get(o.timelineId) ?? page) <= page),
        );
        if (missed) return { ripple, missed };
    }
    return null;
}

/** A row of a performer's, as `rippleLayers` reads it */
export interface LayerRow extends RippleWindow {
    readonly marcherId: number;
    readonly layer: number;
}

/** A row of the same performers in another move */
export interface OtherLayerRow extends LayerRow {
    readonly id?: number;
    /** It is in a page's own move, or in another ripple, which a ripple's rows go above */
    readonly pageMove?: boolean;
}

/**
 * The layer each of a ripple's rows needs at the counts it is given (`rows`), by assignment id, for
 * those that need another, or the move in the way (`blocked`). Rows go above a page's own moves
 * and other ripples they run over (`OtherLayerRow.pageMove`), so nobody is cut off: they finish,
 * then the other move catches up. A row stays under a move already above it that began earlier and
 * ends sooner: that one finishes first, and goes a layer up itself (its row is in `layers` too)
 * when there is no room under it.
 */
export function rippleLayers<T extends OtherLayerRow>(
    rows: readonly (LayerRow & { readonly id: number })[],
    others: readonly T[],
): { layers: Map<number, number> } | { blocked: T } {
    const layers = new Map<number, number>();
    for (const a of rows) {
        const theirs = others.filter((o) => o.marcherId === a.marcherId);
        const over = theirs.filter((o) => o.layer >= a.layer && meet(o, a));
        const first = over.filter(
            (o) => o.layer > a.layer && o.start < a.start && o.end < a.end,
        );
        const under = over.filter((o) => !first.includes(o));
        if (under.length === 0) continue;
        const layer = Math.max(...under.map((o) => o.layer)) + 1;
        const blocked = under.find((o) => !o.pageMove);
        if (blocked) return { blocked };
        layers.set(a.id, layer);
        let above = layer;
        for (const o of [...first].sort((x, y) => x.layer - y.layer)) {
            above += 1;
            if (o.layer >= above) break;
            const inTheWay = theirs.find(
                (x) =>
                    !first.includes(x) &&
                    x.layer > o.layer &&
                    x.layer <= above &&
                    meet(x, o),
            );
            if (!o.pageMove || o.id === undefined || inTheWay)
                return { blocked: inTheWay ?? o };
            layers.set(o.id, above);
        }
    }
    return { layers };
}
