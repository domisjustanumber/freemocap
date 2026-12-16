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
