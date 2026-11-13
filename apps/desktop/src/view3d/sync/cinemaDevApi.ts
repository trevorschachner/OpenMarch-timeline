/**
 * A dev console helper for the Director's stored camera track (ADR 0015),
 * until the track gets its editor: `window.openmarchCinema`, in development
 * builds of the editor only. There is no other UI for it.
 *
 * - `seedDemoTrack()` stores the demo track (a built-in shot every 16
 *   counts) as the show's own, as one undo step;
 * - `clearTrack()` removes every shot, so the Director plays the demo again;
 * - `shots()` lists what is stored.
 */
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { asc } from "drizzle-orm";
import { db, schema } from "@/global/database/db";
import type { DbConnection } from "@/db-functions/types";
import { getCameraShots, replaceCameraTrack } from "@/db-functions/cameraShots";
import { invalidateCameraTrack } from "@/hooks/queries/useCameraShots";
import {
    shotValuesOfBuiltinPreset,
    type StoredCameraShot,
} from "@/view3d/core/cameraTrack";
import { demoPresets } from "@/view3d/window/cinema/demoTrack";

export interface CinemaDevApi {
    /** Stores the demo track as the show's camera track. Resolves to the shots stored. */
    seedDemoTrack(): Promise<StoredCameraShot[]>;
    /** Removes every stored shot. */
    clearTrack(): Promise<void>;
    /** The stored shots. */
    shots(): Promise<StoredCameraShot[]>;
}

declare global {
    interface Window {
        /** Camera track dev tools; present only in development builds */
        openmarchCinema?: CinemaDevApi;
    }
}

/**
 * @param database - the show's database
 * @param afterWrite - refreshes what reads the track, here and in the 3D View
 */
export function createCinemaDevApi(
    database: DbConnection,
    afterWrite: () => void | Promise<void>,
): CinemaDevApi {
    return {
        seedDemoTrack: async () => {
            const beats = await database
                .select({ id: schema.beats.id })
                .from(schema.beats)
                .orderBy(asc(schema.beats.position), asc(schema.beats.id))
                .all();
            const stored = await replaceCameraTrack({
                db: database,
                newShots: demoPresets(beats.length).flatMap(
                    ({ count, preset }) => {
                        const beat = beats[count];
                        return beat
                            ? [
                                  {
                                      beatId: beat.id,
                                      values: shotValuesOfBuiltinPreset(preset),
                                  },
                              ]
                            : [];
                    },
                ),
            });
            await afterWrite();
            return stored;
        },
        clearTrack: async () => {
            await replaceCameraTrack({ db: database, newShots: [] });
            await afterWrite();
        },
        shots: () => getCameraShots({ db: database }),
    };
}

/** Installs `window.openmarchCinema` while `enabled` is true. */
export function useCinemaDevApi(
    enabled: boolean,
    database: DbConnection = db,
): void {
    const queryClient = useQueryClient();
    useEffect(() => {
        if (!enabled) return;
        const api = createCinemaDevApi(database, () =>
            invalidateCameraTrack(queryClient),
        );
        window.openmarchCinema = api;
        return () => {
            if (window.openmarchCinema === api) delete window.openmarchCinema;
        };
    }, [database, enabled, queryClient]);
}
