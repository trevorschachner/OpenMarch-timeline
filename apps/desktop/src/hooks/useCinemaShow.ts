import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import type Marcher from "@/global/classes/Marcher";
import type { DatabaseTag } from "@/db-functions/tag";
import { getTagName } from "@/db-functions/tag";
import type { MarcherIdsByTagId } from "@/db-functions/tag";
import type {
    StoredCameraPreset,
    StoredCameraShot,
} from "@/view3d/core/cameraTrack";
import type { ShowCameras } from "@/view3d/core/cameraList";
import type { VenueSettings } from "@/view3d/core/venueSettings";
import type { ShotNames } from "@/cinema/shotText";
import {
    cameraPresetsQueryOptions,
    cameraShotsQueryOptions,
} from "./queries/useCameraShots";
import { allMarchersQueryOptions } from "./queries/useMarchers";
import {
    allTagsQueryOptions,
    marcherIdsForAllTagIdsQueryOptions,
} from "./queries/tags/queries";
import { showCamerasQueryOptions } from "./queries/useShowCameras";
import { storedVenueSettingsQueryOptions } from "./queries/useVenueSettings";

/** A saved view of the venue the show is in, as a rig a shot can use. */
export interface SavedViewRig {
    id: string;
    name: string;
    pose: {
        position: [number, number, number];
        target: [number, number, number];
        fovDeg: number;
    };
    venue: string;
}

/** What the Cinematics workspace reads of the show. */
export type CinemaShowReturn = {
    /** The stored camera shots, by id */
    shots: StoredCameraShot[];
    /** The show's own presets */
    presets: StoredCameraPreset[];
    /** The show's names, for a shot's words */
    names: ShotNames;
    /** The sections that have performers, in the show's order */
    sections: string[];
    tags: { id: number; name: string }[];
    /** The saved views of the venue the show is in */
    savedViews: SavedViewRig[];
    isLoading: boolean;
    hasError: boolean;
};

const NO_NAMES: ShotNames = {
    marcherCount: 0,
    marcherLabel: () => undefined,
    tagName: () => undefined,
    sectionCount: () => 0,
    tagCount: () => 0,
    savedViewName: () => undefined,
    presetName: () => undefined,
};

const EMPTY: Omit<CinemaShowReturn, "isLoading" | "hasError"> = {
    shots: [],
    presets: [],
    names: NO_NAMES,
    sections: [],
    tags: [],
    savedViews: [],
};

export const _combineCinemaShow = (
    results: [
        UseQueryResult<StoredCameraShot[]>,
        UseQueryResult<StoredCameraPreset[]>,
        UseQueryResult<Marcher[]>,
        UseQueryResult<DatabaseTag[]>,
        UseQueryResult<MarcherIdsByTagId>,
        UseQueryResult<ShowCameras>,
        UseQueryResult<VenueSettings | null>,
    ],
): CinemaShowReturn => {
    const [shots, presets, marchers, tags, tagMarchers, cameras, venue] =
        results;
    // The shots and the marchers are what the workspace can't draw without; the rest fill in
    const isLoading = shots.isLoading || marchers.isLoading;
    const hasError = shots.isError || marchers.isError;
    if (isLoading || hasError || !shots.data || !marchers.data)
        return { ...EMPTY, isLoading, hasError };

    const labelOf = new Map(marchers.data.map((m) => [m.id, m.drill_number]));
    const sectionCounts = new Map<string, number>();
    for (const marcher of marchers.data)
        sectionCounts.set(
            marcher.section,
            (sectionCounts.get(marcher.section) ?? 0) + 1,
        );
    const tagList = (tags.data ?? []).map((tag) => ({
        id: tag.id,
        name: getTagName({ tag_id: tag.id, name: tag.name }),
    }));
    const tagNames = new Map(tagList.map((tag) => [tag.id, tag.name]));
    const presetList = presets.data ?? [];
    const presetNames = new Map(presetList.map((p) => [p.id, p.name]));
    const kit = venue.data?.kit;
    const savedViews: SavedViewRig[] = kit
        ? (cameras.data?.venues[kit]?.list ?? []).flatMap((camera) =>
              camera.kind === "view"
                  ? [
                        {
                            id: camera.id,
                            name: camera.name,
                            pose: {
                                position: camera.position,
                                target: camera.target,
                                fovDeg: camera.fovDeg,
                            },
                            venue: kit,
                        },
                    ]
                  : [],
          )
        : [];
    const viewNames = new Map(savedViews.map((view) => [view.id, view.name]));

    return {
        shots: shots.data,
        presets: presetList,
        names: {
            marcherCount: marchers.data.length,
            marcherLabel: (id) => labelOf.get(id),
            tagName: (id) => tagNames.get(id),
            sectionCount: (section) => sectionCounts.get(section) ?? 0,
            tagCount: (id) =>
                (tagMarchers.data?.get(id) ?? []).filter((m) => labelOf.has(m))
                    .length,
            savedViewName: (id) => viewNames.get(id),
            presetName: (id) => presetNames.get(id),
        },
        sections: [...sectionCounts.keys()],
        tags: tagList,
        savedViews,
        isLoading: false,
        hasError: false,
    };
};

/**
 * The show as the Cinematics workspace reads it: the camera track and presets, and the names its
 * shots are described with (marchers, sections, tags, saved views).
 */
export const useCinemaShow = (): CinemaShowReturn =>
    useQueries({
        queries: [
            cameraShotsQueryOptions(),
            cameraPresetsQueryOptions(),
            allMarchersQueryOptions(),
            allTagsQueryOptions(),
            marcherIdsForAllTagIdsQueryOptions(),
            showCamerasQueryOptions(),
            storedVenueSettingsQueryOptions(),
        ],
        combine: _combineCinemaShow,
    });
