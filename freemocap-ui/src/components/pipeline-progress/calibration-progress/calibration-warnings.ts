// The warnings of the calibration panel (ADR-GKX4).
import {shortCameraLabel} from '@skellycam/cameras';

interface LabelledCamera {id: string; index: number; name: string}

/** One text for each camera that the loaded calibration left out (`metadata.left_out_cameras`: camera id -> reason). */
export function leftOutTexts(leftOut: Record<string, string> | undefined): string[] {
    return Object.entries(leftOut ?? {}).map(([cameraId, reason]) => `Camera ${cameraId} is not in this calibration: ${reason}.`);
}

/** During a calibration recording: one text for each open camera that has not seen the board yet. A camera with no live
 *  charuco detection is not checked, so its text says that and not "not seen". */
export function boardWarnings(cameras: LabelledCamera[], checkedIds: ReadonlySet<string>, seenIds: ReadonlySet<string>): string[] {
    return cameras.flatMap(camera => !checkedIds.has(camera.id)
        ? [`${shortCameraLabel(camera)} is not checked for the board: real-time charuco detection does not run for it.`]
        : seenIds.has(camera.id) ? [] : [`${shortCameraLabel(camera)} has not seen the board yet.`]);
}
