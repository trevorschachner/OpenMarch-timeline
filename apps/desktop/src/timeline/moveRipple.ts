import { TICKS_PER_BEAT } from "@openmarch/core";
import { SHOW_START_BEAT } from "./timeMap";

/**
 * Ripples: a move whose performers leave one after another. Nothing about a ripple is stored but
 * the counts each performer leaves and arrives on (its rows walk their whole path in their own
 * counts, spec R-5′), so everything here is read back from those: who goes when, how far apart
 * they leave, and how long each moves. Pure.
 *
 * Beats are moments, the starts of counts. Counts are said as they are taught: a performer leaving
 * with the page leaves on 1, and one moving 4 counts arrives on 5. Many performers in few counts,
 * or few at a slow tempo, leave partway through one too, to the tick (R-5″).
 */

/** `beat` kept to the tick, as it is stored: equal moments are then equal numbers */
export const onTick = (beat: number): number =>
    Math.round(beat * TICKS_PER_BEAT) / TICKS_PER_BEAT;

/** The whole counts `window` touches, which is what its row is stored over */
export const wholeCounts = ({ start, end }: RippleWindow): RippleWindow => ({
    start: Math.floor(start),
    end: Math.ceil(end),
});

/** What everyone in a ripple does at the same moment, while the other they do one after another */
export type AtOnce = "leave" | "arrive";

/** The moment of a performer's counts that tells the order they go in: the one that isn't `atOnce` */
export const turnOf = (
    { start, end }: RippleWindow,
    atOnce: AtOnce | undefined,
): number => (atOnce === "leave" ? end : start);

/** How a ripple's performers follow each other */
export interface RippleTiming {
    /** The beat the first one leaves on */
    readonly start: number;
    /** Counts between one leaving and the next, partway through one too; 0 sends everyone together */
    readonly gap: number;
    /** Counts each one moves; with `atOnce`, the one who moves the fewest */
    readonly counts: number;
    /**
     * Everyone leaves together and they arrive one after another, or the other way round. Left out,
     * they do both one after another
     */
    readonly atOnce?: AtOnce;
}

/** What a new ripple starts with: one count apart, four counts each */
export const DEFAULT_RIPPLE = { gap: 1, counts: 4 } as const;

export const MAX_RIPPLE_GAP = 16;
export const MAX_RIPPLE_COUNTS = 64;

/**
 * How far apart `groups` groups leave so that everyone has arrived `inAll` counts after the first
 * one leaves, each moving `counts`; no further than counts apart go
 */
export const gapWithin = (
    inAll: number,
    { counts, groups }: { readonly counts: number; readonly groups: number },
): number =>
    Math.min(MAX_RIPPLE_GAP, Math.max(0, (inAll - counts) / (groups - 1)));

/** The next counts apart up or down from `gap`: none, a half ("1 and 2 and"), then whole counts */
export function nextGap(gap: number, by: 1 | -1): number {
    if (by === 1) return gap < 0.5 ? 0.5 : Math.floor(gap) + 1;
    if (gap > 1) return Math.ceil(gap) - 1;
    return gap > 0.5 ? 0.5 : 0;
}

/** Whether `gap` is one `nextGap` goes to; any other was worked out from the counts in all */
export const steppedGap = (gap: number): boolean => Number.isInteger(gap * 2);

/**
 * How counts are said: 3, ½, 1½, and for the small gaps of a quick ripple about how many leave in a
 * count: 1/16
 */
export function countsSaid(counts: number): string {
    const whole = Math.floor(counts);
    if (counts - whole === 0.5) return `${whole || ""}½`;
    const part = Math.round(1 / counts);
    // Not where that would be far off, as for 2/7
    if (counts > 0 && part > 2 && Math.abs(counts * part - 1) < 0.06)
        return `1/${part}`;
    return String(Number(counts.toFixed(1)));
}

/**
 * Whether counts `gap` apart are too close for anyone to count, so it's taught as a sight ripple: each
 * goes just after the one a few down from them does. A half, "1 and 2 and", still can be.
 */
export const isSightRipple = (gap: number | null): boolean =>
    gap !== null && gap > 0 && gap < 0.5;

/** The count a moment falls on as it is counted out loud: 3, and "3&" halfway to 4 */
export const countSaid = (count: number): string =>
    `${Math.floor(count)}${count % 1 === 0.5 ? "&" : ""}`;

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
    { start, gap, counts, atOnce }: RippleTiming,
): Map<number, RippleWindow> {
    const out = new Map<number, RippleWindow>();
    const last = order.length - 1;
    order.forEach((step, i) => {
        const leave = onTick(start + (atOnce === "leave" ? 0 : i * gap));
        const arrive = onTick(
            atOnce === undefined
                ? leave + counts
                : start + (atOnce === "arrive" ? last : i) * gap + counts,
        );
        for (const id of step) out.set(id, { start: leave, end: arrive });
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
    /** Counts each one moves, or `null` where they differ; with `atOnce`, the fewest anyone does */
    readonly counts: number | null;
    /** What they all do together, when the other goes one after another (`RippleTiming`) */
    readonly atOnce?: AtOnce;
}

/**
 * How far apart moments `starts` are, in order, or `null` where that differs. Each is kept to the
 * tick, so thirds of a count are a tick off being even.
 */
function evenGap(starts: readonly number[]): number | null {
    if (starts.length === 1) return 0;
    const first = starts[0]!;
    const gap = (starts[starts.length - 1]! - first) / (starts.length - 1);
    const even = starts.every(
        (s, i) => Math.abs(s - first - i * gap) * TICKS_PER_BEAT < 1.001,
    );
    return even ? gap : null;
}

/** Reads a ripple back from its performers' counts; `null` with nobody in it. */
export function readRipple(
    rows: readonly (RippleWindow & { readonly marcherId: number })[],
): ReadRipple | null {
    if (rows.length === 0) return null;
    const leave = sameOf(rows.map((r) => r.start)) !== null;
    const arrive = sameOf(rows.map((r) => r.end)) !== null;
    const atOnce = leave === arrive ? undefined : leave ? "leave" : "arrive";
    const steps = new Map<number, number[]>();
    for (const row of [...rows].sort(
        (a, b) =>
            turnOf(a, atOnce) - turnOf(b, atOnce) || a.marcherId - b.marcherId,
    )) {
        const turn = turnOf(row, atOnce);
        steps.set(turn, [...(steps.get(turn) ?? []), row.marcherId]);
    }
    const turns = [...steps.keys()];
    const lengths = rows.map((r) => onTick(r.end - r.start));
    return {
        order: [...steps.values()],
        windows: new Map(
            rows.map((r) => [r.marcherId, { start: r.start, end: r.end }]),
        ),
        start: Math.min(...rows.map((r) => r.start)),
        end: Math.max(...rows.map((r) => r.end)),
        gap: evenGap(turns),
        counts: atOnce ? Math.min(...lengths) : sameOf(lengths),
        ...(atOnce ? { atOnce } : {}),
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

/** Who leaves first in a ripple: of those leaving together, the one who takes longest */
const leadOf = (rows: readonly PagedRow[]): PagedRow =>
    rows.reduce((lead, r) =>
        r.start < lead.start || (r.start === lead.start && r.end > lead.end)
            ? r
            : lead,
    );

/** What it costs to read a ripple as a page's that its first doesn't move over, or that is taken */
const NOT_THE_FIRST = 1e6;
const PAGE_TAKEN = 1e12;

/** The most ways of giving out pages looked at together; in practice two or three */
const MOST_WAYS = 64;

/** A page a ripple may be on; `free` with nobody in it having another move there */
interface PageChoice {
    readonly page: number;
    readonly away: number;
    readonly leads: boolean;
    readonly free: boolean;
}

/**
 * Whether performer's move `o` has them on page `box` without their ripple row `r`: it is the page's
 * own, or one that goes on past a flag put inside it; or the row was on its way before the page,
 * and runs into a move there that ends after it, which is where they go next.
 */
const takes = (
    o: RippleWindow,
    r: RippleWindow,
    box: RippleWindow,
): boolean => {
    if (o.start === box.start && o.end >= box.end) return true;
    if (r.start >= box.start || !meet(o, box)) return false;
    return o.start >= box.start
        ? o.start < r.end && o.end > r.end
        : o.end >= box.end;
};

/** The pages the performers of a ripple move over, as `ripplePages` weighs them */
const choicesOf = (
    own: readonly PagedRow[],
    others: ReadonlyMap<number, readonly RippleWindow[]>,
    boxes: readonly RippleWindow[],
): PageChoice[] => {
    const lead = leadOf(own);
    return boxes.flatMap((box, page) => {
        if (!own.some((r) => meet(r, box))) return [];
        const free = !own.some((r) =>
            others.get(r.marcherId)?.some((o) => takes(o, r, box)),
        );
        const away = Math.abs(firstCount(box) - lead.start);
        return [{ page, away, leads: meet(lead, box), free }];
    });
};

/**
 * The page each ripple is on, as an index into `boxes`, by timeline id. `rows` holds the ripples'
 * rows and every other row of their performers.
 *
 * A ripple is on one page, whoever is in it: the last to leave may only go after the flag. So the
 * page is read from the first to leave, of the pages it moves over the one whose first count it
 * leaves nearest to, the earlier of two as near. A page anyone in it has a page's own move on is
 * another page, and ripples that share performers are on pages of their own, in the order they
 * leave: they are read together, the way that has them nearest in all, so one that leaves late
 * stays on its page when the next page is rippled too. When that leaves no page, it is one anyone
 * in the ripple moves over, and else one the first moves over. A ripple wholly past the last page
 * is on none.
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
                a.lead.start - b.lead.start ||
                a.lead.end - b.lead.end ||
                a.timelineId - b.timelineId,
        );
    // The ripples right before each one that share performers with it, and the last that asks for each
    const last = new Map<number, number>();
    const before = inOrder.map(({ own }, i) => {
        const shared = new Set(own.flatMap((r) => last.get(r.marcherId) ?? []));
        for (const r of own) last.set(r.marcherId, i);
        return [...shared];
    });
    const askedBy = inOrder.map(() => -1);
    for (const [i, shared] of before.entries())
        for (const k of shared) askedBy[k] = i;

    /** Ways of giving the ripples so far a page, with what they cost; `-1` is no page */
    let ways: { cost: number; pages: number[] }[] = [{ cost: 0, pages: [] }];
    for (const [i, { own }] of inOrder.entries()) {
        const choices = choicesOf(own, others, boxes);
        const next = new Map<string, { cost: number; pages: number[] }>();
        const open = inOrder.flatMap((_, k) => (askedBy[k]! > i ? [k] : []));
        for (const way of ways) {
            const after = Math.max(-1, ...before[i]!.map((k) => way.pages[k]!));
            const take = (page: number, cost: number) => {
                const pages = [...way.pages, page];
                const key = open.map((k) => pages[k] ?? "").join();
                const same = next.get(key);
                if (!same || cost < same.cost) next.set(key, { cost, pages });
            };
            let any = false;
            for (const { page, away, leads, free } of choices) {
                const fits = free && page > after;
                if (!fits && !leads) continue;
                any = true;
                take(
                    page,
                    way.cost +
                        away +
                        (!fits ? PAGE_TAKEN : leads ? 0 : NOT_THE_FIRST),
                );
            }
            if (!any) take(-1, way.cost);
        }
        ways = [...next.values()]
            .sort((a, b) => a.cost - b.cost)
            .slice(0, MOST_WAYS);
    }
    return new Map(
        inOrder.flatMap(({ timelineId }, i) => {
            const page = ways[0]!.pages[i]!;
            return page < 0 ? [] : [[timelineId, page] as const];
        }),
    );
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
    /** It is in another ripple */
    readonly ripple?: boolean;
}

/**
 * The layer each of a ripple's rows needs at the counts it is given (`rows`), by assignment id, for
 * those that need another, or the move in the way (`blocked`). Rows go above a page's own moves
 * and other ripples they run over (`OtherLayerRow.pageMove`), so nobody is cut off: they finish,
 * then the other move catches up. A row stays under a move already above it that began earlier and
 * ends sooner, and under any ripple that does: that one finishes first, and goes up itself (its row
 * is in `layers` too) when there is no room under it.
 */
export function rippleLayers<T extends OtherLayerRow>(
    rows: readonly (LayerRow & { readonly id: number })[],
    others: readonly T[],
): { layers: Map<number, number> } | { blocked: T } {
    const layers = new Map<number, number>();
    for (const a of rows) {
        const theirs = others.filter((o) => o.marcherId === a.marcherId);
        const met = theirs.filter((o) => meet(o, a));
        const first = met.filter((o) =>
            o.ripple
                ? o.start <= a.start && o.end < a.end
                : o.layer > a.layer && o.start < a.start && o.end < a.end,
        );
        const under = met.filter(
            (o) => o.layer >= a.layer && !first.includes(o),
        );
        const blocked = under.find((o) => !o.pageMove);
        if (blocked) return { blocked };
        const layer = Math.max(a.layer, ...under.map((o) => o.layer + 1));
        if (layer !== a.layer) layers.set(a.id, layer);
        let above = layer;
        for (const o of [...first].sort(
            (x, y) => x.layer - y.layer || y.start - x.start,
        )) {
            above += 1;
            if (o.layer >= above) break;
            const passed = theirs.filter(
                (x) => !first.includes(x) && x.layer > o.layer && meet(x, o),
            );
            // A ripple goes above the page moves it passes; nothing else does
            if (o.ripple)
                above = Math.max(
                    above,
                    ...passed.flatMap((x) => (x.pageMove ? x.layer + 1 : [])),
                );
            const to = above;
            const inTheWay = passed.find(
                (x) => x.layer <= to && !(o.ripple && x.pageMove),
            );
            if (!o.pageMove || o.id === undefined || inTheWay)
                return { blocked: inTheWay ?? o };
            layers.set(o.id, above);
        }
    }
    return { layers };
}
