import clsx from "clsx";
import * as Popover from "@radix-ui/react-popover";
import { CaretDownIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import type { ActionId } from "@/shortcuts/definitions";
import { Tip } from "@/components/ui/Tip";
import { POPOVER_CLASS } from "@/components/ui/popupClasses";
import { IconButton } from "@/shapes/editor/EditorBarParts";
import {
    arrowFocus,
    useEditorMenu,
    useMenuFocus,
} from "@/shapes/editor/menuFocus";
import { runAction } from "@/shortcuts/registry";
import { usePanelPlace } from "./usePanelPlace";
import { RIPPLE_WAYS, useRippleStore, type RippleWay } from "./rippleStore";

/**
 * The ways to draw a ripple (UI-29), each its picture, in the bar on the field: all of them side by
 * side while there's one to draw, and a menu once they ripple. The Paths tab has only Ripple itself.
 */
const ACTION: Record<RippleWay, ActionId> = {
    box: "rippleBox",
    shape: "rippleShape",
    point: "ripplePoint",
    order: "rippleOrder",
};

/** A way's name, and what to do with it */
function wayText(way: RippleWay): { label: string; tip: string } {
    switch (way) {
        case "box":
            return {
                label: tolgee.t("ripple.ways.box", "Box"),
                tip: tolgee.t(
                    "ripple.ways.boxTip",
                    "Box: draw it over the marchers, turn it if you like, and pull a side across them",
                ),
            };
        case "shape":
            return {
                label: tolgee.t("ripple.ways.shape", "Shape"),
                tip: tolgee.t(
                    "ripple.ways.shapeTip",
                    "Shape: draw any shape around the marchers, and pull its edge across them",
                ),
            };
        case "point":
            return {
                label: tolgee.t("ripple.ways.point", "Point"),
                tip: tolgee.t(
                    "ripple.ways.pointTip",
                    "Point: press where the ripple starts and drag out, and it spreads in rings like a drop in water",
                ),
            };
        case "order":
            return {
                label: tolgee.t("ripple.ways.order", "Order"),
                tip: tolgee.t(
                    "ripple.ways.orderTip",
                    "Order: drag from marcher to marcher in the order they leave",
                ),
            };
    }
}

/** Where the picture's four marchers stand, in a 24 by 24 view */
const DOTS = [
    [9, 9],
    [16, 9],
    [9, 15],
    [16, 15],
] as const;

/** A way's picture: what's drawn, over a few marchers, with the edge that goes across heavier */
export function RippleWayIcon({ way, size }: { way: RippleWay; size: number }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            aria-hidden
            focusable={false}
        >
            {way === "box" && (
                <>
                    <path d="M4 4.5H21V19.5H4" />
                    <path d="M4 4.5V19.5" strokeWidth={3} />
                </>
            )}
            {way === "shape" && (
                <>
                    <path d="M6 4.5H21V19.5H6" />
                    <path d="M6 4.5L2 12L6 19.5" strokeWidth={3} />
                </>
            )}
            {way === "point" && (
                <>
                    <circle
                        cx={12}
                        cy={12}
                        r={2.5}
                        fill="currentColor"
                        stroke="none"
                    />
                    <circle cx={12} cy={12} r={6} strokeWidth={1.5} />
                    <circle cx={12} cy={12} r={10} strokeWidth={2.5} />
                </>
            )}
            {way === "point" ? null : way === "order" ? (
                <>
                    <path d="M4 18L9 7L15 16L20 6" />
                    {[
                        [4, 18],
                        [9, 7],
                        [15, 16],
                        [20, 6],
                    ].map(([x, y], i) => (
                        <circle
                            key={i}
                            cx={x}
                            cy={y}
                            // The first to leave
                            r={i === 0 ? 3 : 2}
                            fill="currentColor"
                            stroke="none"
                        />
                    ))}
                </>
            ) : (
                DOTS.map(([x, y], i) => (
                    <circle
                        key={i}
                        cx={x}
                        cy={y}
                        r={1.4}
                        fill="currentColor"
                        stroke="none"
                    />
                ))
            )}
        </svg>
    );
}

/** While there's a ripple to draw: the way in use lit, and a press on another changes to it */
export function RippleWaySwitch({ className }: { className?: string }) {
    const current = useRippleStore((s) => s.way);
    return (
        <span
            className="flex items-center gap-2"
            role="group"
            aria-label={tolgee.t("ripple.ways.group", "How to draw the ripple")}
        >
            {RIPPLE_WAYS.map((way) => (
                <IconButton
                    key={way}
                    label={wayText(way).tip}
                    pressed={way === current}
                    // The one in use stays: Done puts the tool away
                    onClick={() => {
                        if (way !== current) runAction(ACTION[way]);
                    }}
                    className={className}
                    testId={`ripple-way-${way}`}
                >
                    <RippleWayIcon way={way} size={18} />
                </IconButton>
            ))}
        </span>
    );
}

/** The bar's once they ripple: the way in use as its picture, and the others behind it */
export function RippleWayMenu({ className }: { className?: string }) {
    const { t } = useTranslate();
    const current = useRippleStore((s) => s.way);
    const [open, setOpen] = useEditorMenu();
    const focus = useMenuFocus((el) =>
        el.querySelector<HTMLElement>('[aria-checked="true"]'),
    );
    const place = usePanelPlace(focus.trigger.ref);
    const label = t("ripple.ways.group");
    return (
        <Popover.Root open={open} onOpenChange={setOpen}>
            <Tip label={label}>
                <Popover.Trigger asChild>
                    <button
                        type="button"
                        aria-label={t("ripple.ways.name", {
                            way: wayText(current).label,
                        })}
                        {...focus.trigger}
                        className={clsx(
                            "rounded-4 hover:bg-text/10 flex min-h-24 items-center gap-4 p-4",
                            className,
                        )}
                        data-testid="ripple-way-menu"
                    >
                        <RippleWayIcon way={current} size={18} />
                        <CaretDownIcon size={10} />
                    </button>
                </Popover.Trigger>
            </Tip>
            <Popover.Portal>
                <Popover.Content
                    {...place.content}
                    {...focus.content}
                    onPointerDown={(e) => e.stopPropagation()}
                    className={clsx(
                        POPOVER_CLASS,
                        "text-body z-50 overflow-y-auto !p-6",
                    )}
                    data-testid="ripple-ways-content"
                >
                    {place.measure}
                    <div
                        className="flex flex-col gap-2"
                        role="menu"
                        aria-label={label}
                        onKeyDown={(e) =>
                            arrowFocus(e, [
                                ...e.currentTarget.querySelectorAll<HTMLElement>(
                                    '[role="menuitemradio"]',
                                ),
                            ])
                        }
                    >
                        {RIPPLE_WAYS.map((way) => {
                            const { label: name, tip } = wayText(way);
                            return (
                                <Tip key={way} label={tip} side="right">
                                    <button
                                        type="button"
                                        role="menuitemradio"
                                        aria-checked={way === current}
                                        onClick={() => {
                                            setOpen(false);
                                            if (way !== current)
                                                runAction(ACTION[way]);
                                        }}
                                        className={clsx(
                                            "rounded-4 hover:bg-text/10 touch:min-h-44 flex min-h-28 items-center gap-8 px-8 text-left",
                                            way === current && "text-accent",
                                        )}
                                        data-testid={`ripple-way-${way}`}
                                    >
                                        <RippleWayIcon way={way} size={18} />
                                        {name}
                                    </button>
                                </Tip>
                            );
                        })}
                    </div>
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
