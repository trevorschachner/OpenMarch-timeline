/**
 * Reading the image a director picks for a prop (docs/3d/starter-props.md): a PNG or JPEG, kept as
 * it is when it's small enough, otherwise scaled down in its own format, with a small PNG of it
 * for the panels. Browser only (createImageBitmap, OffscreenCanvas).
 */
import {
    PICTURE_MAX_FILE_BYTES,
    PICTURE_THUMBNAIL_PX,
    pictureNameOfFile,
    pictureTypeOf,
    storedPictureSize,
    type PictureType,
} from "./propPicture";

/** A picked image, ready to store */
export interface PropPictureImport {
    name: string;
    type: PictureType;
    data: Uint8Array;
    width: number;
    height: number;
    thumbnail: Uint8Array;
}

async function drawn(
    bitmap: ImageBitmap,
    width: number,
    height: number,
    type: PictureType,
): Promise<Uint8Array> {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d")!;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await canvas.convertToBlob({ type, quality: 0.9 });
    return new Uint8Array(await blob.arrayBuffer());
}

/**
 * A picked file as a picture, or the reason it can't be one: `notImage` for anything that isn't
 * a PNG or JPEG the browser can read, `tooLarge` for a file past `PICTURE_MAX_FILE_BYTES`.
 */
export async function readPropPicture(
    file: File,
): Promise<PropPictureImport | "notImage" | "tooLarge"> {
    if (file.size > PICTURE_MAX_FILE_BYTES) return "tooLarge";
    const original = new Uint8Array(await file.arrayBuffer());
    const type = pictureTypeOf(original);
    if (!type) return "notImage";
    let bitmap: ImageBitmap;
    try {
        bitmap = await createImageBitmap(new Blob([original], { type }));
    } catch {
        return "notImage";
    }
    try {
        const size = storedPictureSize(bitmap.width, bitmap.height);
        const small = storedPictureSize(
            bitmap.width,
            bitmap.height,
            PICTURE_THUMBNAIL_PX,
        );
        return {
            name: pictureNameOfFile(file.name),
            type,
            // The file's own bytes unless it has to be scaled down
            data:
                size.width === bitmap.width && size.height === bitmap.height
                    ? original
                    : await drawn(bitmap, size.width, size.height, type),
            ...size,
            thumbnail: await drawn(
                bitmap,
                small.width,
                small.height,
                "image/png",
            ),
        };
    } finally {
        bitmap.close();
    }
}
