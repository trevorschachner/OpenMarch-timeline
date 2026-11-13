/**
 * The camera track's write paths (ADR 0015): the Director's shots in `camera_shots`, a
 * hand-picked set's marchers in `camera_shot_marchers`, and the show's own saved shots in
 * `camera_presets`. Their format is `@/view3d/core/cameraTrack`.
 *
 * Every write is validated against that format first and throws a ZodError without writing, and
 * runs in a `transactionWithHistory`, so it undoes. A stored row that no longer fits the format
 * (a file from a newer build, a hand-edited file) is skipped on read with a warning: the track
 * plays without it.
 */
import { asc, eq, inArray } from "drizzle-orm";
import { schema } from "@/global/database/db";
import type { DbConnection, DbTransaction } from "./types";
import { transactionWithHistory } from "./history";
import { storedBeatIdInTransaction } from "./endlessCounts";
import {
    cameraPresetJsonSchema,
    cameraShotValuesSchema,
    type CameraPresetJson,
    type CameraShotValues,
    type CameraShotValuesInput,
    type StoredCameraPreset,
    type StoredCameraShot,
} from "@/view3d/core/cameraTrack";

type CameraShotRow = typeof schema.camera_shots.$inferSelect;
type CameraPresetRow = typeof schema.camera_presets.$inferSelect;

export interface NewCameraShotArgs {
    /** The beat the shot starts on. May be past the stored counts (endless counts). */
    beatId: number;
    values: CameraShotValuesInput;
    /** The marchers of a `set` subject. Ignored for any other subject. */
    marcherIds?: readonly number[];
}

export interface ModifiedCameraShotArgs {
    id: number;
    beatId?: number;
    /** The parts to change; the rest stay. */
    values?: Partial<CameraShotValuesInput>;
    /** Replaces the marchers of a `set` subject. Ignored for any other subject. */
    marcherIds?: readonly number[];
}

export interface NewCameraPresetArgs {
    name: string;
    preset: CameraPresetJson;
}

export interface ModifiedCameraPresetArgs {
    id: number;
    name?: string;
    preset?: CameraPresetJson;
}

const parseJson = (text: string): unknown => {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
};

/** A row's values in the app's shape, unchecked. */
const rowValues = (row: CameraShotRow) => ({
    rig: row.rig,
    rigSettings: parseJson(row.rig_settings_json),
    subject: parseJson(row.subject_json),
    tightness: row.tightness,
    move: row.move,
    moveSettings: parseJson(row.move_settings_json),
    transition: row.transition,
    transitionLength: row.transition_length,
    notes: row.notes,
});

const columnsOf = (values: CameraShotValues) => ({
    rig: values.rig,
    rig_settings_json: JSON.stringify(values.rigSettings),
    subject_json: JSON.stringify(values.subject),
    tightness: values.tightness,
    move: values.move,
    move_settings_json: JSON.stringify(values.moveSettings),
    transition: values.transition,
    transition_length: values.transitionLength,
    notes: values.notes,
});

const uniqueSorted = (ids: readonly number[]) =>
    [...new Set(ids)].sort((a, b) => a - b);

/** The show's camera shots, by id, each set with its marchers. Never writes. */
export async function getCameraShots({
    db,
}: {
    db: DbConnection | DbTransaction;
}): Promise<StoredCameraShot[]> {
    const rows = await db
        .select()
        .from(schema.camera_shots)
        .orderBy(asc(schema.camera_shots.id))
        .all();
    if (rows.length === 0) return [];
    const members = await db
        .select({
            shot_id: schema.camera_shot_marchers.shot_id,
            marcher_id: schema.camera_shot_marchers.marcher_id,
        })
        .from(schema.camera_shot_marchers)
        .all();
    const marcherIdsByShot = new Map<number, number[]>();
    for (const { shot_id, marcher_id } of members) {
        const list = marcherIdsByShot.get(shot_id);
        if (list) list.push(marcher_id);
        else marcherIdsByShot.set(shot_id, [marcher_id]);
    }

    const shots: StoredCameraShot[] = [];
    for (const row of rows) {
        const values = cameraShotValuesSchema.safeParse(rowValues(row));
        if (!values.success) {
            console.warn(
                `Skipping camera shot ${row.id}: it doesn't match the shot format`,
                values.error,
            );
            continue;
        }
        shots.push({
            id: row.id,
            beatId: row.beat_id,
            marcherIds:
                values.data.subject.kind === "set"
                    ? uniqueSorted(marcherIdsByShot.get(row.id) ?? [])
                    : [],
            ...values.data,
        });
    }
    return shots;
}

async function shotsById(
    tx: DbTransaction,
    ids: readonly number[],
): Promise<StoredCameraShot[]> {
    const wanted = new Set(ids);
    return (await getCameraShots({ db: tx })).filter((s) => wanted.has(s.id));
}

/** Makes `shotId`'s set exactly `marcherIds`, leaving the rows that already match. */
async function setShotMarchers(
    tx: DbTransaction,
    shotId: number,
    marcherIds: readonly number[],
): Promise<void> {
    const wanted = new Set(marcherIds);
    const existing = await tx
        .select({
            id: schema.camera_shot_marchers.id,
            marcher_id: schema.camera_shot_marchers.marcher_id,
        })
        .from(schema.camera_shot_marchers)
        .where(eq(schema.camera_shot_marchers.shot_id, shotId))
        .all();
    const stale = existing.filter((row) => !wanted.has(row.marcher_id));
    if (stale.length > 0)
        await tx
            .delete(schema.camera_shot_marchers)
            .where(
                inArray(
                    schema.camera_shot_marchers.id,
                    stale.map((row) => row.id),
                ),
            )
            .run();
    const have = new Set(existing.map((row) => row.marcher_id));
    const added = uniqueSorted(marcherIds).filter((id) => !have.has(id));
    if (added.length > 0)
        await tx
            .insert(schema.camera_shot_marchers)
            .values(
                added.map((marcher_id) => ({ shot_id: shotId, marcher_id })),
            )
            .run();
}

/** Adds shots to the camera track. */
export async function createCameraShotsInTransaction({
    tx,
    newShots,
}: {
    tx: DbTransaction;
    newShots: readonly NewCameraShotArgs[];
}): Promise<StoredCameraShot[]> {
    // Everything is checked before anything is written
    const checked = newShots.map((shot) => ({
        ...shot,
        values: cameraShotValuesSchema.parse(shot.values),
    }));
    const ids: number[] = [];
    for (const shot of checked) {
        const beatId = await storedBeatIdInTransaction({
            tx,
            beatId: shot.beatId,
        });
        const { id } = await tx
            .insert(schema.camera_shots)
            .values({ beat_id: beatId, ...columnsOf(shot.values) })
            .returning({ id: schema.camera_shots.id })
            .get();
        if (shot.values.subject.kind === "set")
            await setShotMarchers(tx, id, shot.marcherIds ?? []);
        ids.push(id);
    }
    return shotsById(tx, ids);
}

/**
 * Changes shots: their beat, any of their values, and a set's marchers. A shot whose subject is
 * no longer a set loses its marchers. Throws when a shot doesn't exist.
 */
export async function updateCameraShotsInTransaction({
    tx,
    modifiedShots,
}: {
    tx: DbTransaction;
    modifiedShots: readonly ModifiedCameraShotArgs[];
}): Promise<StoredCameraShot[]> {
    if (modifiedShots.length === 0) return [];
    const current = new Map(
        (
            await tx
                .select()
                .from(schema.camera_shots)
                .where(
                    inArray(
                        schema.camera_shots.id,
                        modifiedShots.map((shot) => shot.id),
                    ),
                )
                .all()
        ).map((row) => [row.id, row]),
    );
    // Everything is checked before anything is written
    const checked = modifiedShots.map((shot) => {
        const row = current.get(shot.id);
        if (!row) throw new Error(`Camera shot ${shot.id} doesn't exist`);
        return {
            ...shot,
            values: cameraShotValuesSchema.parse({
                ...rowValues(row),
                ...shot.values,
            }),
        };
    });
    for (const shot of checked) {
        const beat_id =
            shot.beatId === undefined
                ? undefined
                : await storedBeatIdInTransaction({ tx, beatId: shot.beatId });
        await tx
            .update(schema.camera_shots)
            .set({
                ...columnsOf(shot.values),
                ...(beat_id === undefined ? {} : { beat_id }),
            })
            .where(eq(schema.camera_shots.id, shot.id))
            .run();
        if (shot.values.subject.kind !== "set")
            await setShotMarchers(tx, shot.id, []);
        else if (shot.marcherIds)
            await setShotMarchers(tx, shot.id, shot.marcherIds);
    }
    return shotsById(
        tx,
        checked.map((shot) => shot.id),
    );
}

/** Removes shots, and their sets' marchers with them. */
export async function deleteCameraShotsInTransaction({
    tx,
    shotIds,
}: {
    tx: DbTransaction;
    shotIds: ReadonlySet<number>;
}): Promise<void> {
    if (shotIds.size === 0) return;
    const ids = [...shotIds];
    // The members first, by hand, so undo puts each back by its own row
    await tx
        .delete(schema.camera_shot_marchers)
        .where(inArray(schema.camera_shot_marchers.shot_id, ids))
        .run();
    await tx
        .delete(schema.camera_shots)
        .where(inArray(schema.camera_shots.id, ids))
        .run();
}

/** Replaces the whole camera track with `newShots`; none clears it. */
export async function replaceCameraTrackInTransaction({
    tx,
    newShots,
}: {
    tx: DbTransaction;
    newShots: readonly NewCameraShotArgs[];
}): Promise<StoredCameraShot[]> {
    // Checked first, so a refused track leaves the old one in place
    for (const shot of newShots) cameraShotValuesSchema.parse(shot.values);
    const existing = await tx
        .select({ id: schema.camera_shots.id })
        .from(schema.camera_shots)
        .all();
    await deleteCameraShotsInTransaction({
        tx,
        shotIds: new Set(existing.map((row) => row.id)),
    });
    return createCameraShotsInTransaction({ tx, newShots });
}

/**
 * Replaces the whole camera track as one undo step: a generated or recorded track, or none to
 * clear it.
 */
export async function replaceCameraTrack({
    db,
    newShots,
}: {
    db: DbConnection;
    newShots: readonly NewCameraShotArgs[];
}): Promise<StoredCameraShot[]> {
    return transactionWithHistory(db, "replaceCameraTrack", (tx) =>
        replaceCameraTrackInTransaction({ tx, newShots }),
    );
}

const presetOfRow = (row: CameraPresetRow): StoredCameraPreset | undefined => {
    const preset = cameraPresetJsonSchema.safeParse(parseJson(row.json));
    if (!preset.success) {
        console.warn(
            `Skipping camera preset ${row.id}: it doesn't match the preset format`,
            preset.error,
        );
        return undefined;
    }
    return { id: row.id, name: row.name, preset: preset.data };
};

/** The show's own camera presets, by id. Never writes. */
export async function getCameraPresets({
    db,
}: {
    db: DbConnection | DbTransaction;
}): Promise<StoredCameraPreset[]> {
    const rows = await db
        .select()
        .from(schema.camera_presets)
        .orderBy(asc(schema.camera_presets.id))
        .all();
    return rows.flatMap((row) => presetOfRow(row) ?? []);
}

const presetName = (name: string): string => {
    const trimmed = name.trim();
    if (trimmed.length === 0) throw new Error("A camera preset needs a name");
    return trimmed;
};

export async function createCameraPresetsInTransaction({
    tx,
    newPresets,
}: {
    tx: DbTransaction;
    newPresets: readonly NewCameraPresetArgs[];
}): Promise<StoredCameraPreset[]> {
    const checked = newPresets.map((preset) => ({
        name: presetName(preset.name),
        json: JSON.stringify(cameraPresetJsonSchema.parse(preset.preset)),
    }));
    const created: StoredCameraPreset[] = [];
    for (const values of checked) {
        const row = await tx
            .insert(schema.camera_presets)
            .values(values)
            .returning()
            .get();
        created.push(presetOfRow(row)!);
    }
    return created;
}

export async function updateCameraPresetsInTransaction({
    tx,
    modifiedPresets,
}: {
    tx: DbTransaction;
    modifiedPresets: readonly ModifiedCameraPresetArgs[];
}): Promise<void> {
    const checked = modifiedPresets.map((preset) => ({
        id: preset.id,
        set: {
            ...(preset.name === undefined
                ? {}
                : { name: presetName(preset.name) }),
            ...(preset.preset === undefined
                ? {}
                : {
                      json: JSON.stringify(
                          cameraPresetJsonSchema.parse(preset.preset),
                      ),
                  }),
        },
    }));
    for (const { id, set } of checked) {
        if (Object.keys(set).length === 0) continue;
        await tx
            .update(schema.camera_presets)
            .set(set)
            .where(eq(schema.camera_presets.id, id))
            .run();
    }
}

/**
 * Removes presets. A shot whose rig names a removed preset (`show:<id>`) stays and plays from
 * the press box.
 */
export async function deleteCameraPresetsInTransaction({
    tx,
    presetIds,
}: {
    tx: DbTransaction;
    presetIds: ReadonlySet<number>;
}): Promise<void> {
    if (presetIds.size === 0) return;
    await tx
        .delete(schema.camera_presets)
        .where(inArray(schema.camera_presets.id, [...presetIds]))
        .run();
}

// ------------------------------------------------- the editor's edits, each one undo step

/**
 * Puts a shot on a beat: a new shot, or, when the beat already starts one, that shot with the new
 * values (the newest, if it has several), so the editor never makes two shots on one count.
 */
export async function putCameraShotInTransaction({
    tx,
    shot,
}: {
    tx: DbTransaction;
    shot: NewCameraShotArgs;
}): Promise<StoredCameraShot> {
    const beatId = await storedBeatIdInTransaction({ tx, beatId: shot.beatId });
    const onBeat = await tx
        .select({ id: schema.camera_shots.id })
        .from(schema.camera_shots)
        .where(eq(schema.camera_shots.beat_id, beatId))
        .orderBy(asc(schema.camera_shots.id))
        .all();
    const existing = onBeat[onBeat.length - 1];
    if (!existing) {
        const [created] = await createCameraShotsInTransaction({
            tx,
            newShots: [{ ...shot, beatId }],
        });
        return created!;
    }
    const [replaced] = await updateCameraShotsInTransaction({
        tx,
        modifiedShots: [
            {
                id: existing.id,
                // Every value: what the old shot had and the new one leaves out goes
                values: cameraShotValuesSchema.parse(shot.values),
                marcherIds: shot.marcherIds ?? [],
            },
        ],
    });
    return replaced!;
}

/** {@link putCameraShotInTransaction} as one undo step. */
export async function putCameraShot({
    db,
    shot,
}: {
    db: DbConnection;
    shot: NewCameraShotArgs;
}): Promise<StoredCameraShot> {
    return transactionWithHistory(db, "putCameraShot", (tx) =>
        putCameraShotInTransaction({ tx, shot }),
    );
}

/** Changes shots as one undo step: a moved cut, or a field of the inspector. */
export async function updateCameraShots({
    db,
    modifiedShots,
}: {
    db: DbConnection;
    modifiedShots: readonly ModifiedCameraShotArgs[];
}): Promise<StoredCameraShot[]> {
    return transactionWithHistory(db, "updateCameraShots", (tx) =>
        updateCameraShotsInTransaction({ tx, modifiedShots }),
    );
}

/** Removes shots as one undo step. */
export async function deleteCameraShots({
    db,
    shotIds,
}: {
    db: DbConnection;
    shotIds: ReadonlySet<number>;
}): Promise<void> {
    return transactionWithHistory(db, "deleteCameraShots", (tx) =>
        deleteCameraShotsInTransaction({ tx, shotIds }),
    );
}

/** Saves a preset to the show as one undo step. */
export async function createCameraPreset({
    db,
    newPreset,
}: {
    db: DbConnection;
    newPreset: NewCameraPresetArgs;
}): Promise<StoredCameraPreset> {
    return transactionWithHistory(db, "createCameraPreset", async (tx) => {
        const [created] = await createCameraPresetsInTransaction({
            tx,
            newPresets: [newPreset],
        });
        return created!;
    });
}

/** Removes presets from the show as one undo step. */
export async function deleteCameraPresets({
    db,
    presetIds,
}: {
    db: DbConnection;
    presetIds: ReadonlySet<number>;
}): Promise<void> {
    return transactionWithHistory(db, "deleteCameraPresets", (tx) =>
        deleteCameraPresetsInTransaction({ tx, presetIds }),
    );
}
