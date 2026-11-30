import { T, useTranslate } from "@tolgee/react";
import { useItemDrawingStore } from "@/stores/ItemDrawingStore";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import { useShowLengths } from "@/hooks/useMeasurementSystem";
import { STARTER_PROPS, type StarterProp } from "@/items/starterProps";
import { StarterPropIcon } from "./StarterPropIcon";

/**
 * Turns the prop tool on to place one starter with a click on the field, and closes the sidebar
 * so the field is clear, as placing an imported model does. `name` is the starter's translated
 * name: its props are numbered after it ("Platform 2").
 */
export function placeStarterProp(starter: StarterProp, name: string) {
    useItemDrawingStore.getState().placeStarter({ starter, baseName: name });
    useSidebarModalStore.getState().setOpen(false);
}

const TILE_CLASS =
    "rounded-6 hover:border-accent/60 focus-visible:outline-accent flex min-w-0 flex-col gap-4 border border-transparent p-2 text-left outline-hidden duration-150 ease-out focus-visible:outline-2";

/**
 * The Props panel's Starters group (docs/3d/starter-props.md): the pieces most shows use, each
 * at a sensible real size. Picking one places it with a click on the field as an ordinary prop,
 * to resize, color and move like one drawn there. Tapping works the same: nothing needs hover.
 */
export default function StarterProps() {
    const { t } = useTranslate();
    const lengths = useShowLengths();
    return (
        <section
            className="flex flex-col gap-12"
            aria-label={t("props.starters.title")}
            data-testid="starter-props"
        >
            <h5 className="text-text/70 text-body font-medium">
                <T keyName="props.starters.title" />
            </h5>
            <div className="grid grid-cols-4 gap-6">
                {STARTER_PROPS.map((starter) => {
                    const { width, depth, height } = starter.size;
                    const size = {
                        width: lengths.format(width),
                        depth: lengths.format(depth),
                        height: lengths.format(height),
                    };
                    return (
                        <button
                            key={starter.id}
                            type="button"
                            onClick={() =>
                                placeStarterProp(starter, t(starter.nameKey))
                            }
                            className={TILE_CLASS}
                            data-testid={`starter-prop-${starter.id}`}
                        >
                            <span className="rounded-4 bg-fg-2 border-stroke text-text flex aspect-[4/3] items-center justify-center border">
                                <StarterPropIcon id={starter.id} />
                            </span>
                            <span className="text-sub text-text min-w-0 px-2 leading-tight font-medium">
                                {t(starter.nameKey)}
                            </span>
                            <span className="text-sub text-text-subtitle min-w-0 px-2 leading-tight tabular-nums">
                                {height > 0
                                    ? t("props.starters.size", size)
                                    : t("props.starters.sizeFlat", size)}
                            </span>
                        </button>
                    );
                })}
            </div>
        </section>
    );
}
