// The display pause of @skellycam/cameras in the live frame loop (ADR-RS8B): during a pause each frame is still
// acknowledged, nothing new is drawn, the overlays of old frames go, and a resume draws the newest frame.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {framePass} from './frame-pass';

test('a pause acknowledges each frame, draws nothing and keeps few overlays; a resume draws the newest frame', () => {
    const pending = {ack: {current: null as number | null}, payload: {current: null as string | null},
        overlays: {current: new Map<number, unknown>()}};
    const acks: number[] = [], drawn: string[] = [];
    const pass = (paused: boolean) => framePass(pending, paused, frame => acks.push(frame), payload => drawn.push(payload));
    const arrive = (frame: number) => {
        pending.ack.current = frame;
        pending.payload.current = `frame ${frame}`;
        pending.overlays.current.set(frame, {});
    };
    arrive(1);
    pass(false);
    assert.deepEqual(drawn, ['frame 1']);
    for (let frame = 2; frame <= 100; frame++) {
        arrive(frame);
        pass(true);
    }
    assert.equal(acks.length, 100, 'each frame is acknowledged during the pause');
    assert.deepEqual(drawn, ['frame 1'], 'nothing new is drawn during the pause');
    assert.ok(pending.overlays.current.size <= 6, `the overlays do not grow: ${pending.overlays.current.size}`);
    pass(false);
    assert.deepEqual(drawn, ['frame 1', 'frame 100'], 'a resume draws the newest frame');
    pass(false);
    assert.equal(drawn.length, 2, 'a frame is drawn once');
});
