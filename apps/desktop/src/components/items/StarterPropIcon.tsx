import type { StarterPropId } from "@/items/starterProps";

/** Each starter as a small line drawing, seen from above and to one side. */
const DRAWINGS: Record<StarterPropId, React.ReactNode> = {
    box: (
        <>
            <path d="M24 5 37 11.5 24 18 11 11.5Z" />
            <path d="M11 11.5V25L24 31.5 37 25V11.5M24 18V31.5" />
        </>
    ),
    platform: (
        <>
            <path d="M24 9 43 17 24 25 5 17Z" />
            <path d="M5 17V22L24 30 43 22V17M24 25V30" />
        </>
    ),
    ramp: (
        <>
            <path d="M14 8 34 16 34 30 14 22Z" />
            <path d="M14 8 5 26 25 34 34 16M5 26 14 22M25 34 34 30" />
        </>
    ),
    stairs: <path d="M8 30V24H16V18H24V12H32V6H40V30ZM8 30 40 30" />,
    frontScreen: (
        <>
            <path d="M8 12 34 6 38 26 12 32Z" />
            <path d="M34 6 37 5 41 25 38 26" />
        </>
    ),
    backPanel: (
        <>
            <path d="M9 7 35 13V32L9 26Z" />
            <path d="M9 7 12 5.5 38 11.5 35 13M38 11.5V30.5L35 32" />
        </>
    ),
    floorTarp: <path d="M24 10 45 19 24 28 3 19Z" />,
    column: (
        <>
            <ellipse cx="24" cy="7" rx="7" ry="3" />
            <path d="M17 7V29A7 3 0 0 0 31 29V7" />
        </>
    ),
    roundPlatform: (
        <>
            <ellipse cx="24" cy="14" rx="15" ry="6.5" />
            <path d="M9 14V22A15 6.5 0 0 0 39 22V14" />
        </>
    ),
};

/** A starter prop's picture on its tile. Decorative: the tile names the starter. */
export function StarterPropIcon({
    id,
    size = 40,
}: {
    id: StarterPropId;
    size?: number;
}) {
    return (
        <svg
            viewBox="0 0 48 36"
            width={size}
            height={(size * 3) / 4}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            aria-hidden
        >
            {DRAWINGS[id]}
        </svg>
    );
}
