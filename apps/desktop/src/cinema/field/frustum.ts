/**
 * A camera as the 2D field draws it (Cinematics workspace): where it stands on the ground and
 * the part of the ground its picture covers, seen from above. Pure, in world meters
 * (`@openmarch/core` `world.ts`: +X toward side 2, +Z toward the audience).
 */
import type { CameraPose, WorldPoint } from "@openmarch/core";

/** The picture shape the frustum is drawn for: the 3D View's usual wide picture. */
export const FRUSTUM_ASPECT = 16 / 9;
/**
 * How far a camera's wedge is drawn, as a multiple of the distance to its target: it ends where
 * the camera is looking, so it marks the view without covering the field behind it.
 */
const REACH_PAST_TARGET = 1;
/** A camera this close to straight over its target (m on the ground) is drawn as looking down. */
const OVERHEAD_GROUND_DISTANCE = 1;

export type GroundFrustum =
    /** A camera off to a side: a wedge from where it stands, opening toward what it looks at */
    | {
          kind: "wedge";
          eye: WorldPoint;
          target: WorldPoint;
          /** The far ends of the picture's left and right edges, on the ground */
          left: WorldPoint;
          right: WorldPoint;
      }
    /** A camera looking straight down: the rectangle of ground in its picture */
    | {
          kind: "overhead";
          eye: WorldPoint;
          target: WorldPoint;
          /** In order around the rectangle */
          corners: [WorldPoint, WorldPoint, WorldPoint, WorldPoint];
      };

const DEG = Math.PI / 180;

/** The horizontal field of view, in radians, of a vertical one at a picture shape. */
export function horizontalFov(fovDeg: number, aspect: number): number {
    return 2 * Math.atan(Math.tan((fovDeg * DEG) / 2) * aspect);
}

/** The camera's place and picture on the ground, seen from above. */
export function frustumOnGround(
    pose: CameraPose,
    aspect: number = FRUSTUM_ASPECT,
): GroundFrustum {
    const [ex, ey, ez] = pose.position;
    const [tx, ty, tz] = pose.target;
    const eye = { x: ex, z: ez };
    const target = { x: tx, z: tz };
    const dx = tx - ex;
    const dz = tz - ez;
    const ground = Math.hypot(dx, dz);

    if (ground < OVERHEAD_GROUND_DISTANCE) {
        // Looking down: the picture's top is away from the audience (toward -Z)
        const halfDepth =
            Math.max(ey - ty, 0) * Math.tan((pose.fovDeg * DEG) / 2);
        const halfWidth = halfDepth * aspect;
        return {
            kind: "overhead",
            eye,
            target,
            corners: [
                { x: tx - halfWidth, z: tz - halfDepth },
                { x: tx + halfWidth, z: tz - halfDepth },
                { x: tx + halfWidth, z: tz + halfDepth },
                { x: tx - halfWidth, z: tz + halfDepth },
            ],
        };
    }

    const half = horizontalFov(pose.fovDeg, aspect) / 2;
    const heading = Math.atan2(dx, dz);
    // The edges reach as far as the middle of the picture does: to the target
    const reach = (ground * REACH_PAST_TARGET) / Math.cos(half);
    const edge = (angle: number): WorldPoint => ({
        x: ex + reach * Math.sin(angle),
        z: ez + reach * Math.cos(angle),
    });
    // Seen from behind the camera, its left is the smaller angle when it looks toward -Z
    return {
        kind: "wedge",
        eye,
        target,
        left: edge(heading + half),
        right: edge(heading - half),
    };
}

/**
 * A point kept inside a box with a margin, for a marker whose camera stands outside the pane.
 * `moved` says whether it had to move.
 */
export function clampToBox(
    point: { x: number; y: number },
    box: { width: number; height: number },
    margin: number,
): { x: number; y: number; moved: boolean } {
    const x = Math.min(Math.max(point.x, margin), box.width - margin);
    const y = Math.min(Math.max(point.y, margin), box.height - margin);
    return { x, y, moved: x !== point.x || y !== point.y };
}
