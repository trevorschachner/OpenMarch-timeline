/**
 * Performer positions for the 3D View (ADR 0010 D-6, docs/3d/design.md §8).
 *
 * This is the only place the 3D View computes where a performer is. Scene code
 * calls {@link useShowPositions} once and reads positions from the
 * {@link ShowPositions} it returns.
 *
 * - Positions come from the timeline resolver, as the 2D canvas and the
 *   exports get them: a show time becomes a beat through the tempo map
 *   (`beatAtTime`), and the resolver gives every marcher's position there.
 * - The window builds its own resolver from the timeline tables. Every
 *   committed timeline change in the editor invalidates
 *   {@link VIEW3D_TIMELINE_QUERY_KEY} (`useView3dPublisher`), so it is rebuilt.
 * - Positions are in world meters on the ground plane (`@openmarch/core`
 *   `pixelsToWorld`): +X toward side 2, +Z toward the audience.
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import {
    createResolver,
    type FieldProperties,
    type Resolver,
    type WorldPoint,
} from "@openmarch/core";
import { db, schema } from "@/global/database/db";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import type { CountClock } from "@/timeline/countGrid";
import { PositionBuffer, playbackBeat } from "@/timeline/positionBuffer";
import { readTimelineTablesSnapshotWith } from "@/timeline/timelineRows";
import { VIEW3D_TIMELINE_QUERY_KEY } from "@/view3d/sync/protocol";

/** As in `@openmarch/core` `world.ts`. */
const METERS_PER_INCH = 0.0254;

/**
 * What {@link ShowPositions} needs from a resolver. `marcherIds()` must be
 * ascending, as `@openmarch/core`'s resolver returns them (`PositionSource`):
 * {@link PositionBuffer} finds marchers by binary search.
 */
export type PositionResolver = Pick<
    Resolver,
    "marcherIds" | "positionAt" | "positionsAt"
> &
    Partial<Pick<Resolver, "spanInfos">>;

/** A walk a marcher takes in their own counts (a ripple's; spec R-5′), in show time. */
export interface OwnCountsWalk {
    /** The ripple it's in: the stored timeline its moves share, one move per marcher */
    readonly rippleId: number;
    readonly startMs: number;
    readonly endMs: number;
}

/**
 * Every marcher's position at any show time, from one resolver and the show's
 * beats. Reading positions at one time for many marchers samples the resolver
 * once: the last sampled time is kept, so read all marchers at one time before
 * moving to the next.
 *
 * Sampling is the shared {@link PositionBuffer} and `playbackBeat`, as the 2D
 * fields sample it, so both views agree on where a marcher is at a time.
 */
export class ShowPositions {
    private readonly known: ReadonlySet<number>;
    private readonly sampled: PositionBuffer;
    private sampledMs = Number.NaN;

    constructor(
        private readonly resolver: PositionResolver,
        /** The show's counts, going on past the stored ones (endless counts) */
        private readonly clock: CountClock,
        /** The stored timeline each transition is on, which a ripple's share */
        private readonly timelineOf: ReadonlyMap<number, number> = new Map(),
    ) {
        this.known = new Set(resolver.marcherIds());
        this.sampled = new PositionBuffer({
            marcherIds: () => resolver.marcherIds(),
            positionsAt: (beat, out) => {
                resolver.positionsAt(beat, out);
                return true;
            },
        });
    }

    /**
     * The beat position at show time `ms`, as positions are sampled there:
     * what the 2D field draws at (props' Outlines are keyed by it).
     */
    beatAt(ms: number): number {
        return playbackBeat(this.clock, ms);
    }

    /**
     * The walks `marcherId` takes in their own counts, in order: when each
     * leaves and arrives, partway through a count or not.
     */
    ownWalks(marcherId: number): OwnCountsWalk[] {
        if (!this.known.has(marcherId)) return [];
        const walks: OwnCountsWalk[] = [];
        for (const s of this.resolver.spanInfos?.(marcherId) ?? []) {
            if (!s.whole || s.transitionId === null) continue;
            const start = Math.max(s.start, s.walk?.start ?? s.start);
            const end = Math.min(s.end, s.walk?.end ?? s.end);
            if (end > start)
                walks.push({
                    rippleId:
                        this.timelineOf.get(s.transitionId) ?? s.transitionId,
                    startMs: this.clock.timeAtBeat(start) * 1000,
                    endMs: this.clock.timeAtBeat(end) * 1000,
                });
        }
        return walks;
    }

    /** Whether the resolver knows `marcherId`. */
    has(marcherId: number): boolean {
        return this.known.has(marcherId);
    }

    /**
     * Writes a marcher's position at `ms` into `out`, in world meters, and
     * returns true; returns false, leaving `out` untouched, when the resolver
     * doesn't know the marcher or the time isn't a number. Allocates nothing.
     *
     * @param marcherId - the marcher
     * @param ms - show time in milliseconds
     * @param fieldProperties - the show's field, for the pixel-to-meter mapping
     * @param out - receives the position in world meters
     */
    positionInto(
        marcherId: number,
        ms: number,
        fieldProperties: FieldProperties,
        out: WorldPoint,
    ): boolean {
        if (!this.known.has(marcherId) || Number.isNaN(ms)) return false;
        if (ms !== this.sampledMs) {
            this.sampled.fill(playbackBeat(this.clock, ms));
            this.sampledMs = ms;
        }
        const i = this.sampled.indexOf(marcherId);
        if (i < 0) return false;
        const buffer = this.sampled.buffer;
        this.toWorld(buffer[i * 2], buffer[i * 2 + 1], fieldProperties, out);
        return true;
    }

    /**
     * {@link positionInto} for one marcher at many times: reads only them, and
     * keeps the last sampled time, so following a path costs nothing per other
     * marcher.
     */
    pathPointInto(
        marcherId: number,
        ms: number,
        fieldProperties: FieldProperties,
        out: WorldPoint,
    ): boolean {
        if (!this.known.has(marcherId) || Number.isNaN(ms)) return false;
        const p = this.resolver.positionAt(marcherId, this.beatAt(ms));
        this.toWorld(p[0], p[1], fieldProperties, out);
        return true;
    }

    /** Field pixels to world meters, as `pixelsToWorld`, into `out`. */
    private toWorld(
        x: number,
        y: number,
        fieldProperties: FieldProperties,
        out: WorldPoint,
    ): void {
        const k =
            (fieldProperties.stepSizeInches * METERS_PER_INCH) /
            fieldProperties.pixelsPerStep;
        out.x = (x - fieldProperties.centerFrontPoint.xPixels) * k;
        out.z = (y - fieldProperties.centerFrontPoint.yPixels) * k;
    }

    /** {@link positionInto} returning a new point, or null. */
    positionAt(
        marcherId: number,
        ms: number,
        fieldProperties: FieldProperties,
    ): WorldPoint | null {
        const out = { x: 0, z: 0 };
        return this.positionInto(marcherId, ms, fieldProperties, out)
            ? out
            : null;
    }
}

/** The window's own reading of the timeline tables. */
export interface View3dTimeline {
    readonly resolver: Resolver;
    /** The stored timeline each transition is on, by transition id */
    readonly timelineOf: ReadonlyMap<number, number>;
}

async function readView3dTimeline(): Promise<View3dTimeline> {
    const { timeline_transitions: T } = schema;
    const { tables, extra } = await readTimelineTablesSnapshotWith(db, [
        db.select({ id: T.id, timelineId: T.timeline_id }).from(T),
    ]);
    return {
        resolver: createResolver(tables.snapshot),
        timelineOf: new Map(extra[0].map((t) => [t.id, t.timelineId])),
    };
}

/** The window's resolver, cold-built from the timeline tables. */
export const view3dResolverQueryOptions = () => ({
    queryKey: VIEW3D_TIMELINE_QUERY_KEY,
    queryFn: readView3dTimeline,
    // A resolver is not plain data: never merge an old one into a new one
    structuralSharing: false,
});

export type ShowPositionsReturn = {
    /** Null until the resolver and the beats have loaded, and on error. */
    positions: ShowPositions | null;
    isLoading: boolean;
    hasError: boolean;
};

/**
 * Loads the show's resolver and beats in the 3D View window and returns the
 * {@link ShowPositions} over them. A new object comes back whenever either
 * changes, so callers can key on it. Every caller in the window gets the same
 * object for the same resolver and counts, so they share its samples and one
 * layout a frame (`performerLift.ts`).
 */
let shared: {
    timeline: View3dTimeline;
    clock: CountClock;
    positions: ShowPositions;
} | null = null;

/** The one {@link ShowPositions} for this resolver and these counts. */
function sharedPositions(
    timeline: View3dTimeline,
    clock: CountClock,
): ShowPositions {
    if (shared?.timeline !== timeline || shared.clock !== clock)
        shared = {
            timeline,
            clock,
            positions: new ShowPositions(
                timeline.resolver,
                clock,
                timeline.timelineOf,
            ),
        };
    return shared.positions;
}

export function useShowPositions(): ShowPositionsReturn {
    const {
        countGrid,
        isLoading: timingLoading,
        hasError: timingError,
    } = useTimingObjects();
    const {
        data: timeline,
        isLoading: resolverLoading,
        isError: resolverError,
    } = useQuery(view3dResolverQueryOptions());

    return useMemo(() => {
        const isLoading = timingLoading || resolverLoading;
        const hasError = timingError || resolverError;
        if (isLoading || hasError || !timeline)
            return { positions: null, isLoading, hasError };
        return {
            positions: sharedPositions(timeline, countGrid),
            isLoading: false,
            hasError: false,
        };
    }, [
        countGrid,
        timeline,
        timingLoading,
        timingError,
        resolverLoading,
        resolverError,
    ]);
}
