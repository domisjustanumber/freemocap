// The warnings of the calibration panel (ADR-GKX4):
// - The calibrated panel shows one warning for each camera of `metadata.left_out_cameras` of the loaded calibration:
//   "Camera <id> is not in this calibration: <reason>."
// - During a calibration recording the panel shows one warning for each open camera that has not seen the board yet:
//   "Cam N · <name> has not seen the board yet." A camera has seen the board when a charuco block of the live overlay
//   showed at least one inner corner since the recording started, the rule of the charuco line (ADR-6GRW). The warning
//   goes when the camera sees the board.
// - A camera with no live charuco detection (not in a running real-time pipeline, or charuco tracking off) is not
//   checked: "Cam N · <name> is not checked for the board: real-time charuco detection does not run for it."
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {boardWarnings, leftOutTexts} from './calibration-warnings';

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
