/**
 * A picture on a prop's faces (docs/3d/starter-props.md; ADR 0010, amendment 2026-12-03): a back
 * panel's print, a front screen's art, a floor tarp's design. The picture is a show asset of kind
 * `picture`; the prop names it in `items.picture` (`library:<id>@<version hash>`) and says which
 * faces it is on in `items.picture_faces`.
 *
 * Parts: `artwork`, the image as stored (PNG or JPEG, at most `PICTURE_MAX_PX` on its longest
 * edge), and `thumbnail`, a small PNG of it for the Edit Prop panel and the Assets view. The
 * sidecar holds the artwork's type and size.
 *
 * Pure: no React, no database.
 */
import { z } from "zod";
import type { ShowAsset } from "@/db-functions/showAssets";
import type { PropForm } from "@/db-functions/items";
import { showAssetRefValue } from "@/showAssets/ref";
import { propFormOf } from "./propForm";

export const PICTURE_ASSET_KIND = "picture";
/** The part that holds the image */
export const PICTURE_ARTWORK_PART = "artwork";
/** The part that holds its small PNG */
export const PICTURE_THUMBNAIL_PART = "thumbnail";

/** The image types a picture can be */
export const PICTURE_TYPES = ["image/png", "image/jpeg"] as const;
export type PictureType = (typeof PICTURE_TYPES)[number];

/** The longest edge the show stores; a larger image is scaled down to it as it's added */
export const PICTURE_MAX_PX = 2048;
/** The largest file a picture is read from */
export const PICTURE_MAX_FILE_BYTES = 100 * 1024 * 1024;
/** The thumbnail's longest edge */
export const PICTURE_THUMBNAIL_PX = 192;

const pictureSidecarSchema = z.object({
    type: z.enum(PICTURE_TYPES),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
});

/** One of the show's pictures, as the editor and the 3D View read it. */
export interface ShowPicture {
    /** The value a prop names it by: `library:<id>@<version hash>` */
    readonly value: string;
    readonly name: string;
    /** The image's blob hash, type and size in pixels */
    readonly artwork: string;
    readonly type: PictureType;
    readonly width: number;
    readonly height: number;
    /** The small PNG's blob hash; undefined for a picture stored without one */
    readonly thumbnail: string | undefined;
}

/** A stored asset as a picture, or null when it isn't one this build can read. */
export function pictureOfAsset(asset: ShowAsset): ShowPicture | null {
    if (asset.kind !== PICTURE_ASSET_KIND) return null;
    const artwork = asset.parts[PICTURE_ARTWORK_PART];
    const sidecar = pictureSidecarSchema.safeParse(asset.sidecar);
    if (!artwork || !sidecar.success) return null;
    return {
        value: showAssetRefValue(asset),
        name: asset.name,
        artwork,
        ...sidecar.data,
        thumbnail: asset.parts[PICTURE_THUMBNAIL_PART],
    };
}

/** The show's pictures by the value that names them. */
export function showPictures(
    assets: readonly ShowAsset[] | null | undefined,
): Map<string, ShowPicture> {
    const out = new Map<string, ShowPicture>();
    for (const asset of assets ?? []) {
        const picture = pictureOfAsset(asset);
        if (picture) out.set(picture.value, picture);
    }
    return out;
}

/** What `items.picture_faces` can hold: where the Edit Prop panel's "Show on" puts the picture */
export const PICTURE_FACES = ["front", "front,back", "top"] as const;
export type PictureFaces = (typeof PICTURE_FACES)[number];
/** One face of a prop that a picture is drawn on */
export type PictureFace = "front" | "back" | "top";

/**
 * Whether a prop can show a picture: one drawn as a block or a ramp on a rectangle Outline.
 * Stairs, circles, custom outlines and props drawn as a 3D model take a color only.
 */
export function takesPicture(
    item: { kind: string; model: string | null; form: string | null },
    outlineType: string,
): boolean {
    return (
        item.kind === "prop" &&
        !item.model &&
        outlineType === "rectangle" &&
        propFormOf(item.form, outlineType) !== "stairs"
    );
}

/**
 * Where a picture can go on a prop of this form and height, the first being where it goes unless
 * the prop says otherwise: a flat prop shows it on top, a ramp on its sloped face (which is how a
 * front screen carries its art), and a block on its front, its front and back, or its top.
 */
export function pictureFaceChoices(
    form: PropForm | null,
    height: number,
): readonly PictureFaces[] {
    if (!(height > 0)) return ["top"];
    if (form === "ramp") return ["front"];
    return PICTURE_FACES;
}

/** The choice a prop's stored faces make, among those its form and height allow. */
export function pictureFacesOf(
    stored: string | null | undefined,
    form: PropForm | null,
    height: number,
): PictureFaces {
    const choices = pictureFaceChoices(form, height);
    return choices.find((choice) => choice === stored) ?? choices[0];
}

/** A face's size in meters, across and up, as the picture sees it. */
export function pictureFaceSize(
    face: PictureFace,
    form: PropForm | null,
    size: { width: number; depth: number; height: number },
): { across: number; up: number } {
    if (face === "top") return { across: size.width, up: size.depth };
    // A ramp's front is its slope, from the ground at the front to the high edge at the back
    if (form === "ramp")
        return { across: size.width, up: Math.hypot(size.depth, size.height) };
    return { across: size.width, up: size.height };
}

/** The part of a picture a face shows, as fractions of the image from its bottom left corner */
export interface PictureCrop {
    u0: number;
    v0: number;
    u1: number;
    v1: number;
}

/**
 * How a picture fills a face: scaled to cover it and cut at the center, never stretched
 * (props-spec "Fit", fill mode). `imageAspect` and `faceAspect` are widths over heights.
 */
export function coverCrop(
    imageAspect: number,
    faceAspect: number,
): PictureCrop {
    if (!(imageAspect > 0) || !(faceAspect > 0))
        return { u0: 0, v0: 0, u1: 1, v1: 1 };
    if (faceAspect >= imageAspect) {
        // The face is wider than the picture: its full width, with the top and bottom cut
        const shown = imageAspect / faceAspect;
        return { u0: 0, v0: (1 - shown) / 2, u1: 1, v1: (1 + shown) / 2 };
    }
    const shown = faceAspect / imageAspect;
    return { u0: (1 - shown) / 2, v0: 0, u1: (1 + shown) / 2, v1: 1 };
}

/**
 * The size to store an image of `width` × `height` pixels at: the same, or scaled down so its
 * longest edge is `PICTURE_MAX_PX`.
 */
export function storedPictureSize(
    width: number,
    height: number,
    maxPx = PICTURE_MAX_PX,
): { width: number; height: number } {
    const scale = Math.min(1, maxPx / Math.max(width, height));
    return {
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
    };
}

/** The image type of these bytes, from their first bytes, or null when they are neither. */
export function pictureTypeOf(data: Uint8Array): PictureType | null {
    const starts = (...bytes: number[]) =>
        bytes.every((byte, i) => data[i] === byte);
    if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))
        return "image/png";
    if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
    return null;
}

/** A file's name without its extension, as a picture's name: "Act 1 panel.jpg" → "Act 1 panel". */
export function pictureNameOfFile(fileName: string): string {
    return (
        fileName
            .replace(/\.[^./\\]+$/, "")
            .trim()
            .slice(0, 200) || "Picture"
    );
}
