// The warnings of the calibration panel (ADR-GKX4):
// - The calibrated panel shows one warning for each camera of `metadata.left_out_cameras` of the loaded calibration:
//   "Camera <id> is not in this calibration: <reason>." A connected camera shows by its label, "Camera N · <name>", here
//   and in the progress pop-up.
// - During a calibration recording the panel shows one warning for each open camera that has not seen the board yet:
//   "Cam N · <name> has not seen the board yet." A camera has seen the board when a charuco block of the live overlay
//   showed at least one inner corner since the recording started, the rule of the charuco line (ADR-6GRW). The warning
//   goes when the camera sees the board.
// - A camera with no live charuco detection (not in a running real-time pipeline, or charuco tracking off) is not
//   checked: "Cam N · <name> is not checked for the board: real-time charuco detection does not run for it."
// - While real-time processing runs (not while a start runs) and the calibration applies in part (ADR-W99Y), the panel
//   shows one warning for each live camera with `match_kind` "unmatched":
//   "Cam N · <name> is not in this calibration: 3D ignores it and shows it in 2D only." A camera that
//   `metadata.left_out_cameras` names already has its text with the reason and gets no second text. With fewer than two
//   matched cameras of two or more, the panel shows one text: "3D is off: it needs at least two cameras of this
//   calibration."
// - After a calibration aligned to the ChArUco ground plane, the panel shows "Calibration board was not lying flat, so the
//   3D view will be tilted. Lay it flat and record again if you want to correct this." when the mean image-up direction
//   of the calibrated cameras (minus the camera y axis in world axes) is more than 45 degrees from world +Z. No text when
//   the ChArUco alignment is off or failed, or when the mean direction is shorter than 0.5.
//   Known limit: cameras on one side that pitch down more than 45 degrees at a flat board also show the text.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {BOARD_TILT_TEXT, boardTiltTexts, boardWarnings, ignoredTexts, leftOutTexts, recordedCameraText} from './calibration-warnings';

const cameras = [{id: 'a', index: 0, name: 'C922'}, {id: 'b', index: 1, name: 'Kiyo Pro'}, {id: 'c', index: 2, name: 'C930e'}];

test('the failure text of a calibration names the connected cameras, also by the longer id of a recording', () => {
    const live = [{id: '1625', index: 0, name: 'C930e'}, {id: '3b2d', index: 1, name: 'c922'}];
    assert.equal(recordedCameraText('Only camera 357228 can be used. Camera 16252b: it never saw the board. Camera 3b2d0d: it never saw more than 6 corners.', live),
        'Only camera 357228 can be used. Camera 0 · C930e: it never saw the board. Camera 1 · c922: it never saw more than 6 corners.');
    assert.equal(recordedCameraText('Using 7x5 calibration board', []), 'Using 7x5 calibration board');
});

test('each left-out camera of the loaded calibration has one warning with its reason', () => {
    assert.deepEqual(leftOutTexts({'16252b': 'it never saw the board'}, cameras),
        ['Camera 16252b is not in this calibration: it never saw the board.']);
    assert.deepEqual(leftOutTexts({}, cameras), []);
    assert.deepEqual(leftOutTexts(undefined, cameras), [], 'an older server sends no left-out cameras');
});

test('a camera warns until it sees the board; a camera with no live detection is not checked', () => {
    assert.deepEqual(boardWarnings(cameras, new Set(['a', 'b']), new Set(['a'])), [
        'Cam 1 · Kiyo Pro has not seen the board yet.',
        'Cam 2 · C930e is not checked for the board: real-time charuco detection does not run for it.',
    ]);
    assert.deepEqual(boardWarnings(cameras, new Set(['a', 'b', 'c']), new Set(['a', 'b', 'c'])), [], 'all seen: no warning');
    assert.deepEqual(boardWarnings(cameras.slice(0, 1), new Set(), new Set(['a'])),
        ['Cam 0 · C922 is not checked for the board: real-time charuco detection does not run for it.'],
        'with no live detection a corner count cannot say "seen"');
});

test('a live camera that the calibration does not describe has one warning; fewer than two matched turn 3D off', () => {
    const live = (kinds: string[]) => kinds.map((match_kind, index) => ({id: cameras[index].id, match_kind}));
    assert.deepEqual(ignoredTexts(live(['exact', 'exact', 'unmatched']), cameras, {}),
        ['Cam 2 · C930e is not in this calibration: 3D ignores it and shows it in 2D only.']);
    assert.deepEqual(ignoredTexts(live(['exact', 'exact', 'unmatched']), cameras, {c: 'no board'}), [],
        'the left-out text already names it with its reason');
    assert.deepEqual(ignoredTexts([{id: '3572', match_kind: 'exact'}, {id: '3b2d', match_kind: 'exact'}, {id: '1625', match_kind: 'unmatched'}],
        cameras, {'16252b': 'no board'}), [], 'the take label is longer than the live id of the same camera');
    assert.deepEqual(ignoredTexts(live(['exact', 'unmatched', 'unmatched']), cameras, {}),
        ['3D is off: it needs at least two cameras of this calibration.']);
    assert.deepEqual(ignoredTexts(live(['exact', 'exact', 'exact']), cameras, {}), [], 'all matched');
    assert.deepEqual(ignoredTexts(live(['unmatched']), cameras, {}), [], 'one camera: no 3D to turn off');
});

/** The camera-to-world matrix of a camera whose image up is `degrees` from world +Z (a pitch about world x). */
function pitched(degrees: number, sign = 1): number[][] {
    const a = degrees * Math.PI / 180;
    const up = [0, sign * Math.sin(a), Math.cos(a)];
    const x = [sign, 0, 0], y = up.map(v => -v);
    const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    return [0, 1, 2].map(row => [x[row], y[row], z[row]]);
}

test('a board that was not lying flat tilts the world; the panel says so only for a ChArUco alignment', () => {
    const calibration = (degrees: number[], method: 'charuco' | 'person' | null = 'charuco', sign = 1) => ({
        cameras: degrees.map(value => ({world_orientation: pitched(value, sign)})),
        metadata: {alignment_result: method === null ? null : {method}},
    });
    assert.deepEqual(boardTiltTexts(calibration([77.1, 50.6])), [BOARD_TILT_TEXT], 'the upright board of 2026-12-16');
    assert.deepEqual(boardTiltTexts(calibration([28.3, 73.4, 45.2])), [BOARD_TILT_TEXT], 'the board of 2026-12-08 was not flat either');
    assert.deepEqual(boardTiltTexts(calibration([10, 20, 30])), [], 'cameras that look a little down at a flat floor board');
    assert.deepEqual(boardTiltTexts(calibration([77.1, 50.6], 'person')), [], 'no ChArUco alignment');
    assert.deepEqual(boardTiltTexts(calibration([77.1, 50.6], null)), [], 'the alignment failed');
    assert.deepEqual(boardTiltTexts({cameras: [{world_orientation: pitched(0)}, {world_orientation: pitched(180)}],
        metadata: {alignment_result: {method: 'charuco'}}}), [], 'the mean direction is too short');
    assert.deepEqual(boardTiltTexts(calibration([70, 75])), [BOARD_TILT_TEXT], 'known limit: steep cameras on one side of a flat board');
    assert.deepEqual(boardTiltTexts(null), []);
});
