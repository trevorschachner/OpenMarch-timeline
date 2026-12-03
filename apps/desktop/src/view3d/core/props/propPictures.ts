/**
 * Where a prop's picture is drawn (docs/3d/starter-props.md): a flat rectangle laid on each face
 * that shows it, in the unit block the prop's instance matrix scales (`writePropMatrix`): 1 m
 * wide on X and centered, its base on y = 0 and its top on y = 1, 1 m deep on Z with the front
 * (toward the audience) at +0.5.
 *
 * Pure: no three.js.
 */
import type { PropForm } from "@/db-functions/items";
import type { PictureCrop, PictureFace } from "@/items/propPicture";

/**
 * A face's four corners, x y z each, from its bottom left as someone facing it sees it, then
 * bottom right, top right, top left: counterclockwise, so the rectangle faces outward. A ramp's
 * front is its slope, from the ground at the front up to the high edge at the back. The top is
 * seen from above with the audience at the bottom, so its picture reads upright from the stands.
 */
export function pictureQuad(
    face: PictureFace,
    form: PropForm | null,
): readonly number[] {
    if (face === "top")
        return [-0.5, 1, 0.5, 0.5, 1, 0.5, 0.5, 1, -0.5, -0.5, 1, -0.5];
    if (face === "back")
        return [0.5, 0, -0.5, -0.5, 0, -0.5, -0.5, 1, -0.5, 0.5, 1, -0.5];
    const high = form === "ramp" ? -0.5 : 0.5;
    return [-0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 1, high, -0.5, 1, high];
}

/** The two triangles of a {@link pictureQuad} */
export const PICTURE_QUAD_INDEX: readonly number[] = [0, 1, 2, 0, 2, 3];

/**
 * Writes a quad's texture coordinates, u v for each corner in {@link pictureQuad}'s order, so it
 * shows `crop` of the picture. The back shows the picture mirrored, as a print seen from behind.
 */
export function writePictureUvs(
    out: Float32Array,
    crop: PictureCrop,
    face: PictureFace,
): void {
    const [left, right] =
        face === "back" ? [crop.u1, crop.u0] : [crop.u0, crop.u1];
    out.set([left, crop.v0, right, crop.v0, right, crop.v1, left, crop.v1]);
}
