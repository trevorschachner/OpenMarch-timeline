import clsx from "clsx";
import tolgee from "@/global/singletons/Tolgee";
import ActionButton from "@/shortcuts/ActionButton";
import type { ActionId } from "@/shortcuts/definitions";
import { Tip } from "@/components/ui/Tip";
import { IconButton } from "@/shapes/editor/EditorBarParts";
import { TOOL_BUTTON } from "@/pathways/PathPenButton";
import { runAction } from "@/shortcuts/registry";
import { RIPPLE_WAYS, useRippleStore, type RippleWay } from "./rippleStore";

/**
 * The ways to draw a ripple (UI-29), each its picture, as the kinds of shape are in the Shapes tab:
 * in the Paths tab beside Ripple, where picking one opens the tool, and in the bar by the marchers.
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

/** In the Paths tab: picking one opens the tool that way, and picking it again puts it away */
export function RippleWayButtons({ disabled }: { disabled: boolean }) {
    const on = useRippleStore((s) => (s.on ? s.way : null));
    return RIPPLE_WAYS.map((way) => {
        const { label, tip } = wayText(way);
        return (
            <Tip key={way} label={tip} action={ACTION[way]}>
                <span>
                    <ActionButton
                        action={ACTION[way]}
                        tooltip=""
                        disabled={disabled}
                        aria-pressed={on === way}
                        aria-label={tolgee.t(
                            "ripple.ways.name",
                            "Ripple: {way}",
                            { way: label },
                        )}
                        data-testid={`toolbar-ripple-${way}`}
                        className={clsx(
                            TOOL_BUTTON,
                            on === way ? "text-accent" : "text-text",
                        )}
                    >
                        <RippleWayIcon way={way} size={22} />
                        {label}
                    </ActionButton>
                </span>
            </Tip>
        );
    });
}

/** In the bar by the marchers: the way in use lit, and a press on another changes to it */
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
