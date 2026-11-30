import type { XY } from "@openmarch/core";
import type { NewItemArgs, PropForm, SurfaceType } from "@/db-functions/items";
import { METERS_PER_FOOT } from "@/view3d/core/sizes/units";

/**
 * Starter props (docs/3d/starter-props.md): the handful of pieces most shows use, each a recipe
 * for an ordinary prop at a sensible real size. Nothing about the starter is stored: once placed
 * it is a prop like one drawn on the field, resized, colored and moved the same way.
 */

export type StarterPropId =
    | "box"
    | "platform"
    | "ramp"
    | "stairs"
    | "frontScreen"
    | "backPanel"
    | "floorTarp"
    | "roundPlatform"
    | "column";

export interface StarterProp {
    readonly id: StarterPropId;
    /** Tolgee key of its name, `props.starters.<id>` */
    readonly nameKey: string;
    readonly outlineType: "rectangle" | "circle";
    readonly surfaceType: SurfaceType;
    /** A ramp or stairs in place of a block (`items.form`); rectangles only */
    readonly form?: PropForm;
    /** In meters; a height of 0 is a flat Floor prop */
    readonly size: {
        readonly width: number;
        readonly depth: number;
        readonly height: number;
    };
}

/** A starter whose size is written in feet, as the builds it stands for are measured. */
const starter = (
    id: StarterPropId,
    outlineType: StarterProp["outlineType"],
    surfaceType: SurfaceType,
    [widthFt, depthFt, heightFt]: readonly [number, number, number],
    form?: PropForm,
): StarterProp => ({
    id,
    nameKey: `props.starters.${id}`,
    outlineType,
    surfaceType,
    ...(form ? { form } : {}),
    size: {
        width: widthFt * METERS_PER_FOOT,
        depth: depthFt * METERS_PER_FOOT,
        height: heightFt * METERS_PER_FOOT,
    },
});

/** The starters, in the order the Props panel shows them. Sizes from 4 × 8 ft sheet builds. */
export const STARTER_PROPS: readonly StarterProp[] = [
    starter("box", "rectangle", "obstacle", [4, 4, 4]),
    starter("platform", "rectangle", "platform", [8, 4, 2]),
    // High at the back, down to the ground toward the audience
    starter("ramp", "rectangle", "platform", [4, 8, 2], "ramp"),
    // Three steps, the top one flush with a platform
    starter("stairs", "rectangle", "platform", [4, 3, 2], "stairs"),
    // A ramp stood steep: its face leans back 14°, tilted up toward the stands
    starter("frontScreen", "rectangle", "obstacle", [8, 1, 4], "ramp"),
    // A sheet on edge, 4 in thick
    starter("backPanel", "rectangle", "obstacle", [8, 4 / 12, 10]),
    starter("floorTarp", "rectangle", "floor", [40, 30, 0]),
    starter("roundPlatform", "circle", "platform", [6, 6, 2]),
    starter("column", "circle", "obstacle", [2, 2, 8]),
];

/** The starter with this id, or undefined when there is none. */
export const starterPropById = (
    id: string | undefined,
): StarterProp | undefined => STARTER_PROPS.find((s) => s.id === id);

/**
 * A new prop from a starter: centered on `home`, on field from `beatId`, at the starter's size,
 * facing the audience. Unlocked and with no color or model, so it draws as a plain block, or as
 * the starter's ramp or stairs.
 */
export function newStarterProp({
    starter,
    name,
    home,
    beatId,
}: {
    starter: StarterProp;
    name: string;
    home: XY;
    beatId: number;
}): NewItemArgs {
    return {
        kind: "prop",
        name,
        surfaceType: starter.surfaceType,
        ...(starter.form ? { form: starter.form } : {}),
        home,
        beatId,
        geometry: {
            outlineType: starter.outlineType,
            ...starter.size,
            rotation: 0,
        },
    };
}
