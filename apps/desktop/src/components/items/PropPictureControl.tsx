import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImageIcon } from "@phosphor-icons/react";
import { T, useTranslate } from "@tolgee/react";
import {
    Button,
    Select,
    SelectContent,
    SelectItem,
    SelectTriggerCompact,
} from "@openmarch/ui";
import type { DatabaseItem } from "@/db-functions/items";
import { updateItemsMutationOptions } from "@/hooks/queries/useItems";
import { setPropPictureMutationOptions } from "@/hooks/queries/usePropPictures";
import {
    showAssetBlobCache,
    showAssetsQueryOptions,
} from "@/hooks/queries/useShowAssets";
import type { ShowLengths } from "@/hooks/useMeasurementSystem";
import { propFormOf } from "@/items/propForm";
import {
    pictureFaceChoices,
    pictureFaceSize,
    pictureFacesOf,
    showPictures,
    type PictureFaces,
} from "@/items/propPicture";
import { readPropPicture } from "@/items/propPictureFile";
import { useBytesUrl } from "./modelImport/ModelImportReview";

/** The translation key of each "Show on" choice */
const FACES_KEY: Record<PictureFaces, string> = {
    front: "props.picture.faces.front",
    "front,back": "props.picture.faces.frontBack",
    top: "props.picture.faces.top",
};

/** A stored picture's small PNG, or the image icon while there is none */
function PictureThumbnail({ hash }: { hash: string | undefined }) {
    const { data: png } = useQuery({
        queryKey: ["show_asset_blob", hash],
        queryFn: async () =>
            (hash ? await showAssetBlobCache.get(hash) : undefined) ?? null,
        enabled: !!hash,
        staleTime: Infinity,
    });
    const url = useBytesUrl(png ?? undefined, "image/png");
    return (
        <span
            className="rounded-4 border-stroke bg-fg-2 flex h-48 w-64 shrink-0 items-center justify-center overflow-hidden border"
            aria-hidden
        >
            {url ? (
                <img
                    src={url}
                    alt=""
                    draggable={false}
                    className="h-full w-full object-contain"
                    data-testid="prop-picture-thumbnail"
                />
            ) : (
                <ImageIcon size={20} className="text-text-subtitle" />
            )}
        </span>
    );
}

/**
 * A prop's picture in its edit view (docs/3d/starter-props.md): choose a PNG or JPEG, see it,
 * take it off, and say which face shows it when the prop has more than one to offer. The picture
 * fills the face and is cropped, never stretched, so the face's size is stated for whoever makes
 * the image.
 */
export function PropPictureControl({
    item,
    size,
    lengths,
}: {
    item: DatabaseItem;
    /** The prop's size at the playhead, in meters */
    size: { width: number; depth: number; height: number };
    lengths: ShowLengths;
}) {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    const setPicture = useMutation(setPropPictureMutationOptions(queryClient));
    const updateItems = useMutation(updateItemsMutationOptions(queryClient));
    const { data: assets } = useQuery(showAssetsQueryOptions());
    const input = useRef<HTMLInputElement>(null);
    const [problem, setProblem] = useState<string | null>(null);

    const picture = item.picture
        ? showPictures(assets).get(item.picture)
        : undefined;
    // Names a picture the show no longer has (removed, then an undo brought it back)
    const missing = !!assets && !!item.picture && !picture;
    const form = propFormOf(item.form, "rectangle");
    const choices = pictureFaceChoices(form, size.height);
    const faces = pictureFacesOf(item.picture_faces, form, size.height);
    const face = pictureFaceSize(faces === "top" ? "top" : "front", form, size);

    const onPick = async (file: File | undefined) => {
        if (!file) return;
        setProblem(null);
        try {
            const read = await readPropPicture(file);
            if (read === "notImage") setProblem(t("props.picture.notImage"));
            else if (read === "tooLarge")
                setProblem(t("props.picture.tooLarge"));
            else setPicture.mutate({ itemId: item.id, picture: read });
        } catch (error) {
            console.warn("Couldn't read the picked image", error);
            setProblem(t("props.picture.notImage"));
        }
    };

    return (
        <div
            className="text-body flex flex-col gap-8"
            data-testid="prop-picture"
        >
            <span className="text-text/70">
                <T keyName="props.picture.label" />
            </span>
            <div className="flex items-center gap-8">
                <PictureThumbnail hash={picture?.thumbnail} />
                <div className="flex min-w-0 flex-col items-start gap-4">
                    {picture && (
                        <span
                            className="text-sub max-w-full truncate"
                            title={picture.name}
                        >
                            {picture.name}
                        </span>
                    )}
                    <div className="flex flex-wrap gap-6">
                        <Button
                            variant="secondary"
                            size="compact"
                            disabled={setPicture.isPending}
                            data-testid="prop-picture-choose"
                            onClick={() => input.current?.click()}
                        >
                            {item.picture
                                ? t("props.picture.replace")
                                : t("props.picture.choose")}
                        </Button>
                        {item.picture && (
                            <Button
                                variant="secondary"
                                size="compact"
                                data-testid="prop-picture-remove"
                                onClick={() =>
                                    updateItems.mutate([
                                        { itemId: item.id, picture: null },
                                    ])
                                }
                            >
                                <T keyName="props.picture.remove" />
                            </Button>
                        )}
                    </div>
                </div>
                <input
                    ref={input}
                    type="file"
                    accept="image/png,image/jpeg"
                    className="hidden"
                    data-testid="prop-picture-file"
                    onChange={(e) => {
                        void onPick(e.target.files?.[0]);
                        e.target.value = "";
                    }}
                />
            </div>
            {choices.length > 1 && item.picture && (
                <label className="flex flex-col gap-4">
                    <span className="text-text/70">
                        <T keyName="props.picture.showOn" />
                    </span>
                    <Select
                        value={faces}
                        onValueChange={(value) =>
                            updateItems.mutate([
                                { itemId: item.id, pictureFaces: value },
                            ])
                        }
                    >
                        <SelectTriggerCompact label={t(FACES_KEY[faces])} />
                        <SelectContent>
                            {choices.map((choice) => (
                                <SelectItem key={choice} value={choice}>
                                    {t(FACES_KEY[choice])}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </label>
            )}
            <p
                className="text-sub text-text-subtitle"
                data-testid="prop-picture-hint"
            >
                <T
                    keyName="props.picture.fills"
                    params={{
                        width: lengths.format(face.across),
                        height: lengths.format(face.up),
                    }}
                />
            </p>
            {missing && (
                <p
                    className="text-sub text-text-subtitle"
                    data-testid="prop-picture-missing"
                >
                    <T keyName="props.picture.missing" />
                </p>
            )}
            {problem && (
                <p className="text-sub text-red" role="alert">
                    {problem}
                </p>
            )}
        </div>
    );
}
