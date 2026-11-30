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

/** As the Draw tiles under it, so the two rows read as one set of ways to make a prop */
/** A formatted length that never breaks inside itself: a narrow tile wraps at the × only */
const unbroken = (length: string) => length.replaceAll(" ", "\u00a0");

const TILE_CLASS =
    "bg-fg-2 hover:bg-fg-3 border-stroke rounded-6 focus-visible:outline-accent flex min-w-0 flex-col items-center gap-4 border px-4 py-12 text-center outline-hidden transition-colors focus-visible:outline-2";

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
            <div className="grid grid-cols-5 gap-8">
                {STARTER_PROPS.map((starter) => {
                    const { width, depth, height } = starter.size;
                    const size = {
                        width: unbroken(lengths.format(width)),
                        depth: unbroken(lengths.format(depth)),
                        height: unbroken(lengths.format(height)),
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
                            <StarterPropIcon id={starter.id} />
                            <span className="text-sub leading-tight">
                                {t(starter.nameKey)}
                            </span>
                            <span className="text-text-subtitle text-sub flex flex-col leading-tight tabular-nums">
                                <span>
                                    {t("props.starters.footprint", size)}
                                </span>
                                {height > 0 && (
                                    <span>
                                        {t("props.starters.tall", size)}
                                    </span>
                                )}
                            </span>
                        </button>
                    );
                })}
            </div>
        </section>
    );
}
