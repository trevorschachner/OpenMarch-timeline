/**
 * Props' pictures in the 3D View (docs/3d/starter-props.md): a textured rectangle on each face
 * that shows one, laid over the prop's block (`PropBlocks.tsx`) and moved with the same matrix,
 * so the picture follows the prop as it moves, turns and changes size. The picture fills the face
 * and is cropped to it, never stretched; its clear parts show the prop's color underneath.
 *
 * A show has a handful of pictured props, so each face is its own small mesh. Images are read
 * from the show's assets by hash and shared by every prop that shows the same one.
 */
// cspell:ignore metalness
import { useEffect, useMemo, useRef } from "react";
import {
    BufferAttribute,
    BufferGeometry,
    Group,
    Mesh,
    MeshStandardMaterial,
    SRGBColorSpace,
    Texture,
} from "three";
import { itemGeometryAt, type WorldPoint } from "@openmarch/core";
import { showAssetBlobCache } from "@/hooks/queries/useShowAssets";
import { propFormOf } from "@/items/propForm";
import {
    coverCrop,
    pictureFaceSize,
    pictureFacesOf,
    type PictureFace,
    type ShowPicture,
} from "@/items/propPicture";
import {
    writePropMatrix,
    type PropTrack,
} from "@/view3d/core/props/propBlocks";
import {
    PICTURE_QUAD_INDEX,
    pictureQuad,
    writePictureUvs,
} from "@/view3d/core/props/propPictures";
import { requestDraw } from "../drawWake";

/** A prop that shows a picture: its track, the picture, and the faces it says it is on */
export interface PicturedProp {
    track: PropTrack;
    picture: ShowPicture;
    /** `items.picture_faces` as stored */
    faces: string | null;
}

const FACES: readonly PictureFace[] = ["front", "back", "top"];

interface FaceMesh {
    face: PictureFace;
    mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
    uvs: Float32Array;
    /** Whether the prop shows this face now; it draws once its image has loaded too */
    on: boolean;
    /** The face's width over height the uvs were last written for */
    aspect: number;
}

interface PropMeshes {
    prop: PicturedProp;
    faces: FaceMesh[];
}

function faceMesh(prop: PicturedProp, face: PictureFace): FaceMesh {
    const form = propFormOf(prop.track.form, "rectangle");
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(pictureQuad(face, form)), 3),
    );
    const uvs = new Float32Array(8);
    geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
    geometry.setIndex([...PICTURE_QUAD_INDEX]);
    geometry.computeVertexNormals();
    const material = new MeshStandardMaterial({
        roughness: 0.9,
        metalness: 0,
        // Clear parts of the picture show the prop's color
        transparent: true,
        depthWrite: false,
        // Drawn on the block's own face: pulled toward the camera so the two don't flicker
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = "view3d-prop-picture";
    mesh.matrixAutoUpdate = false;
    // Props move anywhere on the field; skip the stale bounds test
    mesh.frustumCulled = false;
    mesh.visible = false;
    return { face, mesh, uvs, on: false, aspect: Number.NaN };
}

/** A stored image as a texture, right way up */
async function loadTexture(picture: ShowPicture): Promise<Texture> {
    const bytes = await showAssetBlobCache.get(picture.artwork);
    if (!bytes) throw new Error(`the show has no picture ${picture.artwork}`);
    const bitmap = await createImageBitmap(
        new Blob([bytes as Uint8Array<ArrayBuffer>], { type: picture.type }),
        // Straight alpha, as the material blends it: soft edges keep their color
        { imageOrientation: "flipY", premultiplyAlpha: "none" },
    );
    const texture = new Texture(bitmap);
    // The bitmap is already flipped
    texture.flipY = false;
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
}

const matrix = new Float32Array(16);
const point: WorldPoint = { x: 0, z: 0 };

export interface PropPictures {
    /** Every picture's meshes, to add to the scene */
    group: Group;
    /**
     * Moves each picture onto its prop at `beat`, as `placePropBlocks` places the blocks. A prop
     * off the field, or one that can't show its picture now, hides it.
     */
    place(
        beat: number,
        positionInto: (marcherId: number, out: WorldPoint) => boolean,
        baseY: number,
        liftOf?: (marcherId: number) => number,
    ): void;
}

/** One prop's faces onto it at `beat`, or hidden when it isn't on the field as a rectangle. */
function placePicture(
    { track, picture, faces: where }: PicturedProp,
    faces: FaceMesh[],
    ...[beat, positionInto, baseY, liftOf]: Parameters<PropPictures["place"]>
): void {
    const geometry = itemGeometryAt(track.changes, beat);
    const shows =
        !!geometry &&
        geometry.outlineType === "rectangle" &&
        positionInto(track.marcherId, point);
    if (!shows) {
        for (const entry of faces) entry.mesh.visible = entry.on = false;
        return;
    }
    const form = propFormOf(track.form, "rectangle");
    const on = pictureFacesOf(where, form, geometry.height).split(",");
    writePropMatrix(
        matrix,
        0,
        geometry,
        point,
        baseY + (liftOf?.(track.marcherId) ?? 0),
    );
    for (const entry of faces) {
        const { face, mesh } = entry;
        entry.on = on.includes(face);
        // Until its image has loaded the prop shows its color
        mesh.visible = entry.on && !!mesh.material.map;
        if (!entry.on) continue;
        mesh.matrix.fromArray(matrix);
        mesh.matrixWorldNeedsUpdate = true;
        const size = pictureFaceSize(face, form, geometry);
        const aspect = size.across / size.up;
        if (aspect === entry.aspect) continue;
        entry.aspect = aspect;
        writePictureUvs(
            entry.uvs,
            coverCrop(picture.width / picture.height, aspect),
            face,
        );
        mesh.geometry.attributes.uv.needsUpdate = true;
    }
}

/**
 * Every picture onto its prop. Each prop is read as it is now (`newest`, by marcher id): a
 * resize, a turn or another face keeps the meshes.
 */
function placePictures(
    list: readonly PropMeshes[],
    newest: ReadonlyMap<number, PicturedProp>,
    ...at: Parameters<PropPictures["place"]>
): void {
    for (const { prop, faces } of list)
        placePicture(newest.get(prop.track.marcherId) ?? prop, faces, ...at);
}

/** The meshes for these props' pictures, rebuilt when the props or their pictures change. */
export function usePropPictures(
    props: readonly PicturedProp[],
    receiveShadow: boolean,
): PropPictures {
    // What the meshes depend on: which prop shows which picture, on a block or a ramp
    const key = props
        .map((p) => `${p.track.marcherId}:${p.picture.value}:${p.track.form}`)
        .join("|");
    const built = useMemo(() => {
        const group = new Group();
        group.name = "view3d-prop-pictures";
        const list: PropMeshes[] = props.map((prop) => {
            const faces = FACES.map((face) => faceMesh(prop, face));
            for (const { mesh } of faces) group.add(mesh);
            return { prop, faces };
        });
        return { group, list };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `props` is read through `key`
    }, [key]);

    // The newest props: a resize, a turn or another face keeps the meshes and is read from here
    const stored = useMemo(
        () => new Map(props.map((p) => [p.track.marcherId, p])),
        [props],
    );

    // Each image once, by its hash, kept while any prop shows it: a change to one prop's picture
    // doesn't load the others' again
    const textures = useRef(new Map<string, Promise<Texture>>());
    const letGo = (hash: string) => {
        const texture = textures.current.get(hash);
        textures.current.delete(hash);
        void texture?.then(
            (map) => {
                (map.image as ImageBitmap | undefined)?.close();
                map.dispose();
            },
            () => {},
        );
    };
    useEffect(() => {
        let live = true;
        const held = textures.current;
        const wanted = new Set(built.list.map((p) => p.prop.picture.artwork));
        for (const hash of [...held.keys()]) if (!wanted.has(hash)) letGo(hash);
        for (const { prop, faces } of built.list) {
            const { picture } = prop;
            let texture = held.get(picture.artwork);
            if (!texture) {
                texture = loadTexture(picture);
                held.set(picture.artwork, texture);
            }
            texture
                .then((map) => {
                    if (!live) return;
                    for (const entry of faces) {
                        entry.mesh.material.map = map;
                        entry.mesh.material.needsUpdate = true;
                        entry.mesh.visible = entry.on;
                    }
                    requestDraw(600);
                })
                .catch((error: unknown) => {
                    console.warn(
                        "3D View: couldn't draw a prop's picture",
                        error,
                    );
                });
        }
        return () => {
            live = false;
            for (const { faces } of built.list)
                for (const { mesh } of faces) {
                    mesh.visible = false;
                    mesh.material.map = null;
                    mesh.geometry.dispose();
                    mesh.material.dispose();
                }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `letGo` only reads the ref
    }, [built]);
    // The images go with the view
    useEffect(
        () => () => {
            for (const hash of [...textures.current.keys()]) letGo(hash);
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on the way out
        [],
    );

    useEffect(() => {
        for (const { faces } of built.list)
            for (const { mesh } of faces) mesh.receiveShadow = receiveShadow;
    }, [built, receiveShadow]);

    return useMemo(
        () => ({
            group: built.group,
            place: (...at) => placePictures(built.list, stored, ...at),
        }),
        [built, stored],
    );
}
