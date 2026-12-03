/**
 * Putting a picture on a prop (docs/3d/starter-props.md): the picked image joins the show's
 * assets, then the prop names it.
 */
import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import { db } from "@/global/database/db";
import { addShowAssetInTransaction } from "@/db-functions/showAssets";
import { updateItems } from "@/db-functions/items";
import {
    PICTURE_ARTWORK_PART,
    PICTURE_ASSET_KIND,
    PICTURE_THUMBNAIL_PART,
} from "@/items/propPicture";
import type { PropPictureImport } from "@/items/propPictureFile";
import { showAssetRefValue } from "@/showAssets/ref";
import { conToastError } from "@/utilities/utils";
import tolgee from "@/global/singletons/Tolgee";
import { itemKeys } from "./useItems";
import { showAssetKeys } from "./useShowAssets";

/**
 * Stores `picture` in the show and puts it on the prop. Storing is outside undo, like every
 * asset; the prop naming it is one undo step. The same image again is the same asset.
 */
export const setPropPictureMutationOptions = (qc: QueryClient) =>
    mutationOptions({
        mutationFn: async ({
            itemId,
            picture,
        }: {
            itemId: number;
            picture: PropPictureImport;
        }) => {
            const { ref } = await db.transaction(async (tx) =>
                addShowAssetInTransaction({
                    tx,
                    asset: {
                        kind: PICTURE_ASSET_KIND,
                        name: picture.name,
                        parts: {
                            [PICTURE_ARTWORK_PART]: picture.data,
                            [PICTURE_THUMBNAIL_PART]: picture.thumbnail,
                        },
                        sidecar: {
                            type: picture.type,
                            width: picture.width,
                            height: picture.height,
                        },
                    },
                }),
            );
            const value = showAssetRefValue(ref);
            await updateItems({
                db,
                modifiedItems: [{ itemId, picture: value }],
            });
            return value;
        },
        onSettled: async () => {
            await qc.invalidateQueries({ queryKey: showAssetKeys.all() });
            await qc.invalidateQueries({ queryKey: itemKeys.all() });
        },
        onError: (e, { picture }) => {
            conToastError(tolgee.t("props.errors.picture"), e, picture.name);
        },
    });
