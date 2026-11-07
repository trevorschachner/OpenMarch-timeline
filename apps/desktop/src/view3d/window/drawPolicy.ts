/**
 * When the 3D View draws (docs/3d/fidelity.md, P7.2): only while something
 * moves, at most 60 fps on mains power and 30 on battery. A paused show with
 * a still camera draws nothing, which is most of the battery the window can
 * save. On a 120 Hz display the mains cap halves the GPU work of playback;
 * a camera the viewer is moving still draws at the display's full rate.
 *
 * Pure: the scene's `DrawWhenNeeded` feeds it the time and what is moving,
 * and turns its answer into `invalidate()` calls.
 */

/** Frame cap on battery power. */
export const BATTERY_FPS = 30;

/**
 * Frame cap on mains power while the camera is still: playback, and the
 * frames after an edit, a seek or a resize. Drill moves at marching tempo
 * gain nothing visible above 60 fps, and a 120 Hz display would otherwise
 * draw every frame twice as often.
 */
export const MAINS_FPS = 60;

/**
 * Wake this much before the cap's next frame is due (ms). `invalidate()` draws
 * on the next display frame, so a timer that fires right on time misses that
 * frame and lands one later (50 ms apart at 60 Hz, 20 fps). Waking early lets
 * the display frame line it up.
 */
export const FRAME_SLACK_MS = 6;

export interface DrawState {
    /** Keep drawing until this time (ms), whatever moves. */
    awakeUntil: number;
    /** When the last frame was drawn (ms), or null before the first. */
    lastFrameMs: number | null;
}

export function createDrawState(): DrawState {
    return { awakeUntil: 0, lastFrameMs: null };
}

/** Keeps drawing for `ms` from `now`, for a change whose effect plays out over time. */
export function wake(state: DrawState, now: number, ms: number): void {
    state.awakeUntil = Math.max(state.awakeUntil, now + ms);
}

export function noteFrame(state: DrawState, now: number): void {
    state.lastFrameMs = now;
}

/**
 * True while the battery frame cap holds the frame rate below the quality
 * fallback's threshold: always on battery. (The mains cap, 60, doesn't.)
 */
export function frameCapped(onBattery: boolean): boolean {
    return onBattery;
}

export interface DrawInputs {
    /** Something animates continuously: playback. */
    moving: boolean;
    onBattery: boolean;
    /**
     * The camera moved since the last frame: a drag, a wheel zoom, a fly-to
     * or a coast. Uncapped on mains power, so the camera feels as smooth as
     * the display allows.
     */
    cameraMoving?: boolean;
}

/** The frame rate to hold to, or null for every display frame. */
export function frameCapFps(inputs: DrawInputs): number | null {
    if (frameCapped(inputs.onBattery)) return BATTERY_FPS;
    return inputs.cameraMoving ? null : MAINS_FPS;
}

/**
 * True when anything still asks for frames: playback, a camera move, or a
 * wake window that hasn't run out. When false the window draws nothing
 * until something wakes it.
 */
export function isAnimating(
    state: DrawState,
    now: number,
    inputs: DrawInputs,
): boolean {
    return inputs.moving || !!inputs.cameraMoving || now < state.awakeUntil;
}

/**
 * How long to wait before the next frame: 0 for the next display frame, a
 * delay in ms to hold a frame cap, or null to stop drawing until woken.
 */
export function nextFrameDelay(
    state: DrawState,
    now: number,
    inputs: DrawInputs,
): number | null {
    if (!isAnimating(state, now, inputs)) return null;
    const fps = frameCapFps(inputs);
    if (fps === null || state.lastFrameMs === null) return 0;
    const wait = 1000 / fps - (now - state.lastFrameMs) - FRAME_SLACK_MS;
    return wait > 0 ? wait : 0;
}

/**
 * Shadows: the sun's shadow camera is fixed on the field, so a camera move
 * never changes the shadow map. It is redrawn only for a while after a
 * change to what casts or lights (kit, lighting, quality, a show edit or a
 * clock change) and while the show plays, instead of every frame.
 */
export const SHADOW_REFRESH_MS = 4000;

/** A camera's world matrix and projection, flattened, to spot a move. */
export type CameraPose = number[];

/**
 * Copies `matrixWorld` and `projection` (16 numbers each) into `last` and
 * returns true if any of them changed: the camera moved, turned or zoomed.
 */
export function cameraPoseChanged(
    last: CameraPose,
    matrixWorld: ArrayLike<number>,
    projection: ArrayLike<number>,
): boolean {
    let changed = last.length !== 32;
    for (let i = 0; i < 32; i++) {
        const v = i < 16 ? matrixWorld[i] : projection[i - 16];
        if (last[i] !== v) {
            changed = true;
            last[i] = v;
        }
    }
    return changed;
}

export interface ShadowState {
    /** Redraw the shadow map on frames before this time (ms). */
    refreshUntil: number;
}

export function createShadowState(): ShadowState {
    return { refreshUntil: 0 };
}

export function refreshShadows(
    state: ShadowState,
    now: number,
    ms: number,
): void {
    state.refreshUntil = Math.max(state.refreshUntil, now + ms);
}

export function shadowsNeedUpdate(state: ShadowState, now: number): boolean {
    return now < state.refreshUntil;
}
