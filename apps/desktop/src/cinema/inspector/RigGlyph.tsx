import {
    ArrowsOutCardinalIcon,
    BinocularsIcon,
    CraneIcon,
    DroneIcon,
    PersonIcon,
    UserFocusIcon,
    VideoCameraIcon,
    type Icon,
} from "@phosphor-icons/react";
import { parseStoredRig } from "@/view3d/core/cameraTrack";
import type { BuiltinRigId, MoveId } from "@openmarch/core";

const RIG_ICONS: Record<BuiltinRigId, Icon> = {
    pressBox: BinocularsIcon,
    yard25: VideoCameraIcon,
    topDown: DroneIcon,
    endZone: VideoCameraIcon,
    lowSideline: PersonIcon,
    frontRow: PersonIcon,
    aerial: DroneIcon,
    closeUp: UserFocusIcon,
    follow: ArrowsOutCardinalIcon,
};

/**
 * A card's picture: a schematic icon for its rig (a crane for a crane-over). A stand-in for a
 * rendered thumbnail of the framing, which needs the 3D window to draw it.
 */
export function RigGlyph({ rig, move }: { rig?: string; move?: MoveId }) {
    const parsed = rig ? parseStoredRig(rig) : null;
    const IconFor =
        move === "craneOver"
            ? CraneIcon
            : parsed?.kind === "builtin"
              ? RIG_ICONS[parsed.id]
              : VideoCameraIcon;
    return (
        <span
            aria-hidden="true"
            className="rounded-4 bg-fg-1 border-stroke text-text-subtitle flex size-28 shrink-0 items-center justify-center border"
        >
            <IconFor size={16} />
        </span>
    );
}
