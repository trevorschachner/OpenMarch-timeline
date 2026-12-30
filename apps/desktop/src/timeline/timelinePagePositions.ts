import {
    createResolver,
    type Resolver,
    type TimelineSnapshot,
} from "@openmarch/core";
import { readRippleRowPages } from "@/db-functions/ripplePages";
import type { DbConnection } from "@/db-functions/types";
import type Page from "@/global/classes/Page";
import { readShowTiming } from "./showTiming";
import { pageEndBeat } from "./timelineCanvas";
import { pageFlags } from "./timelinePlayhead";
import { readTimelineTablesSnapshot } from "./timelineRows";

/**
 * "Marchers on page N" for the exports that still speak in pages (docs/timeline/phases/
 * 07-page-parity.md P7.12): each marcher's position at page N's end beat, sampled from the
 * resolver.
 */

/** One marcher's position on one page, in canvas pixels. */
export interface TimelinePagePosition {
    marcher_id: number;
    page_id: number;
    x: number;
    y: number;
}

/** What sampling needs: a resolver and the pages, read together. */
export interface TimelinePageSnapshot {
    resolver: Pick<Resolver, "marcherIds" | "positionsAt">;
    pages: readonly Pick<Page, "id" | "beats">[];
    /**
     * What walked paths are read from (pathways step 18): the tables the resolver was built
     * from, and its spans. Absent on a stand-in snapshot.
     */
    walks?: {
        host: TimelineSnapshot;
        resolver: Pick<
            Resolver,
            "marcherIds" | "spanInfos" | "positionAt" | "ftlEntry"
        >;
        /** The page box each ripple row is on, by assignment id; absent with none */
        ripplePages?: ReadonlyMap<number, { readonly start: number }>;
    };
}

/**
 * Builds a private resolver (as `acquireExportResolver` does, not subscribed to changes) and reads the
 * pages. It takes no lock: to read one moment, call it inside `withTimelineWriteLock` together
 * with the export's other reads. A wrapped write joins that FIFO lock when it is called, so
 * every write started before the lock is taken has committed by the time this runs.
 */
export async function readTimelinePageSnapshot(
    db: DbConnection,
): Promise<TimelinePageSnapshot> {
    const { snapshot: host } = await readTimelineTablesSnapshot(db);
    const resolver = createResolver(host);
    const { pages } = await readShowTiming(db);
    const ripplePages = await readRippleRowPages(db);
    return { resolver, pages, walks: { host, resolver, ripplePages } };
}

/** How long sampling may hold the main thread before it yields, in milliseconds. */
const SAMPLE_SLICE_MS = 8;

const yieldToEventLoop = () =>
    new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Every marcher the resolver knows, on every page, at the page's end beat (the position the
 * canvas draws for that page). The output is page-major: pages in the order given, marchers in
 * resolver order within each page. Each page is one `positionsAt` call into a reused buffer,
 * and sampling yields to the event loop every few milliseconds so a large show doesn't freeze
 * the UI. Call it after releasing the write lock; the snapshot's resolver is private, so later
 * edits can't change it.
 */
export async function sampleTimelinePagePositions({
    resolver,
    pages,
}: TimelinePageSnapshot): Promise<TimelinePagePosition[]> {
    const marcherIds = resolver.marcherIds();
    const buffer = new Float64Array(2 * marcherIds.length);
    const out: TimelinePagePosition[] = [];
    let sliceStart = performance.now();
    for (const page of pages) {
        resolver.positionsAt(pageEndBeat(page), buffer);
        for (let i = 0; i < marcherIds.length; i++) {
            out.push({
                marcher_id: marcherIds[i]!,
                page_id: page.id,
                x: buffer[2 * i]!,
                y: buffer[2 * i + 1]!,
            });
        }
        if (performance.now() - sliceStart > SAMPLE_SLICE_MS) {
            await yieldToEventLoop();
            sliceStart = performance.now();
        }
    }
    return out;
}

/**
 * `positions` as they are taught: the spot each performer learns for a page. That is where it
 * stands at the page's flag, except in a ripple (UI-29), whose performers may still be on their
 * way there, or not have left yet: one that arrives after the flag learns where it is going, and
 * one that has already left for the next page learns the spot it left. A spot reached only after
 * the last page, where an export ends, isn't used. Charts, which show the field at the flag, take
 * the positions as they are.
 */
export function taughtPagePositions(
    positions: readonly TimelinePagePosition[],
    { pages, walks }: Pick<TimelinePageSnapshot, "pages" | "walks">,
): readonly TimelinePagePosition[] {
    const ripples = walks?.ripplePages;
    if (!walks || !ripples || ripples.size === 0) return positions;
    const boxes = pageFlags(pages).flatMap((f) =>
        f.range ? [{ ...f.range, pageId: f.page.id }] : [],
    );
    const showEnd = boxes[boxes.length - 1]?.end ?? 0;
    const spots = new Map<string, readonly [number, number]>();
    const rippled = new Set(
        walks.host.assignments.flatMap((a) =>
            ripples.has(a.id) ? [a.marcher] : [],
        ),
    );
    for (const marcher of rippled)
        for (const span of walks.resolver.spanInfos(marcher)) {
            if (!span.whole || span.assignmentId === null) continue;
            const own = ripples.get(span.assignmentId);
            if (!own) continue;
            const arrives =
                span.end === span.assignmentEnd && span.end <= showEnd;
            for (const box of boxes) {
                if (span.end <= box.end) continue;
                const before = box.start < own.start;
                // Going there still, or yet to leave; on a page before, already gone
                if (before ? span.start >= box.end : !arrives) continue;
                spots.set(
                    `${marcher}:${box.pageId}`,
                    walks.resolver.positionAt(
                        marcher,
                        before ? span.start : span.end,
                    ),
                );
            }
        }
    return positions.map((row) => {
        const spot = spots.get(`${row.marcher_id}:${row.page_id}`);
        return spot ? { ...row, x: spot[0], y: spot[1] } : row;
    });
}
