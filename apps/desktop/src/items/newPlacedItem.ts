import type { NewItemArgs } from "@/db-functions/items";
import type { Placement } from "@/stores/ItemDrawingStore";
import type { DrawnOutline } from "./itemOutlines";
import { newEquipment, nextEquipmentName } from "./newEquipment";
import { newImportedProp } from "./newImportedProp";
import { newStarterProp } from "./starterProps";

/**
 * The item a placement makes where the prop tool's click landed: front ensemble equipment, an
 * imported model's prop or a starter prop, at the click's center, on field from `beatId`. Its
 * name is the placement's base name numbered after the highest one among `names`, the show's
 * items' names: "Platform 2" after "Platform 1".
 */
export function newPlacedItem({
    placing,
    outline,
    names,
    beatId,
}: {
    placing: Placement;
    outline: DrawnOutline;
    names: readonly (string | null)[];
    beatId: number;
}): NewItemArgs {
    const name = nextEquipmentName(placing.baseName, names);
    const home: [number, number] = [outline.centerX, outline.centerY];
    switch (placing.kind) {
        case "equipment":
            return newEquipment({
                variant: placing.variant,
                name,
                home,
                beatId,
                rotation: outline.rotation,
            });
        case "model":
            return newImportedProp({
                modelValue: placing.modelValue,
                footprint: placing.footprint,
                name,
                home,
                beatId,
                rotation: outline.rotation,
            });
        case "starter":
            return newStarterProp({
                starter: placing.starter,
                name,
                home,
                beatId,
            });
    }
}
