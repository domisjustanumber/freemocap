// The warnings of the calibration panel (ADR-GKX4).
import {labelText, shortCameraLabel} from '@skellycam/cameras';

interface LabelledCamera {id: string; index: number; name: string}

/** `text` with the label of each connected camera that it names. A recording names a camera by a longer start of its
 *  camera key (`3b2d0d`) than the live id (`3b2d`). A camera that is not connected keeps its id. */
export function recordedCameraText(text: string, cameras: LabelledCamera[]): string {
    return labelText(text, text.split(/\W+/).flatMap(id => {
        const camera = cameras.find(item => id.startsWith(item.id));
        return camera ? [{...camera, id}] : [];
    }));
}

/** One text for each camera that the loaded calibration left out (`metadata.left_out_cameras`: camera id -> reason). */
export function leftOutTexts(leftOut: Record<string, string> | undefined, cameras: LabelledCamera[]): string[] {
    return Object.entries(leftOut ?? {}).map(([cameraId, reason]) =>
        recordedCameraText(`Camera ${cameraId} is not in this calibration: ${reason}.`, cameras));
}

/** During a calibration recording: one text for each open camera that has not seen the board yet. A camera with no live
 *  charuco detection is not checked, so its text says that and not "not seen". */
export function boardWarnings(cameras: LabelledCamera[], checkedIds: ReadonlySet<string>, seenIds: ReadonlySet<string>): string[] {
    return cameras.flatMap(camera => !checkedIds.has(camera.id)
        ? [`${shortCameraLabel(camera)} is not checked for the board: real-time charuco detection does not run for it.`]
        : seenIds.has(camera.id) ? [] : [`${shortCameraLabel(camera)} has not seen the board yet.`]);
}

/** While real-time processing runs: one text for each live camera that the calibration does not describe (`match_kind`
 *  "unmatched" in the frame, ADR-W99Y), or one text when 3D is off because fewer than two cameras match. A camera that
 *  `leftOut` names already has the text with its reason. A live id (`3b2d`) and a take label (`3b2d0d`) are both the
 *  start of one camera key, so the longer one starts with the shorter one. */
export function ignoredTexts(live: {id: string; match_kind: string}[], cameras: LabelledCamera[],
                             leftOut: Record<string, string> | undefined): string[] {
    const ignored = live.filter(camera => camera.match_kind === 'unmatched');
    if (ignored.length === 0 || live.length < 2) return [];
    if (live.length - ignored.length < 2) return ['3D is off: it needs at least two cameras of this calibration.'];
    const named = Object.keys(leftOut ?? {});
    return ignored.filter(camera => !named.some(label => label.startsWith(camera.id) || camera.id.startsWith(label))).map(camera => {
        const known = cameras.find(item => item.id === camera.id);
        return `${known ? shortCameraLabel(known) : `Camera ${camera.id}`} is not in this calibration: 3D ignores it and shows it in 2D only.`;
    });
}

export const BOARD_TILT_TEXT = 'Calibration board was not lying flat, so the 3D view will be tilted. Lay it flat and record again if you want to correct this.';
// Measured (camera mean; shoulders-to-ears up of a person in a take of the same calibration): 2026-12-16, upright board,
// 63 and 65 degrees; 2026-12-08, 48 and 51 degrees, so that board was not flat either.
const BOARD_TILT_LIMIT_DEGREES = 45;

/** After a ChArUco ground-plane alignment: the text when the mean image-up direction of the cameras (minus the camera
 *  y axis, column 1 of the camera-to-world `world_orientation`) is far from world +Z, so the board was the floor while
 *  it was not lying flat. */
export function boardTiltTexts(calibration: {cameras: {world_orientation: number[][]}[];
                                             metadata: {alignment_result: {method: string} | null}} | null): string[] {
    if (calibration?.metadata.alignment_result?.method !== 'charuco' || calibration.cameras.length === 0) return [];
    // shortcut: cameras on one side that pitch down more than BOARD_TILT_LIMIT_DEGREES at a flat board show the text wrongly; only cameras around the board cancel out (mean shorter than 0.5); use the board normal of the alignment when a calibration saves it.
    const up = [0, 1, 2].map(axis =>
        -calibration.cameras.reduce((sum, camera) => sum + camera.world_orientation[axis][1], 0) / calibration.cameras.length);
    const length = Math.hypot(...up);
    if (length < 0.5) return [];
    return Math.acos(Math.min(1, Math.max(-1, up[2] / length))) * 180 / Math.PI > BOARD_TILT_LIMIT_DEGREES ? [BOARD_TILT_TEXT] : [];
}
