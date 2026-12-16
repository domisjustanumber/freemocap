// The warnings of the calibration panel (ADR-GKX4):
// - The calibrated panel shows one warning for each camera of `metadata.left_out_cameras` of the loaded calibration:
//   "Camera <id> is not in this calibration: <reason>."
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
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {boardWarnings, ignoredTexts, leftOutTexts} from './calibration-warnings';

const cameras = [{id: 'a', index: 0, name: 'C922'}, {id: 'b', index: 1, name: 'Kiyo Pro'}, {id: 'c', index: 2, name: 'C930e'}];

test('each left-out camera of the loaded calibration has one warning with its reason', () => {
    assert.deepEqual(leftOutTexts({'16252b': '0 of 276 observation frames have at least 7 detected Charuco corners'}),
        ['Camera 16252b is not in this calibration: 0 of 276 observation frames have at least 7 detected Charuco corners.']);
    assert.deepEqual(leftOutTexts({}), []);
    assert.deepEqual(leftOutTexts(undefined), [], 'an older server sends no left-out cameras');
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
