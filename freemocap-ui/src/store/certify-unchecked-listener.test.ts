// Bundled by tools/test-sdk-integration.mjs, then node --test.
// ADR-E9BT: a rejected connect (each caller, also the auto-apply of a tick) and a rejected realtime start with the
// 409 `camera-unchecked` open the pop-up of an unchecked camera model with the models of the 409; no other code does.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import '@/store';  // the app's load order: the store first, then its listeners and the thunks
import {cameraUnchecked} from './certify-unchecked-listener';
import {camerasConnectOrUpdate} from './slices/cameras/cameras-thunks';
import {applyRealtimePipeline} from './slices/realtime/realtime-thunks';
import {refusalError, serializeRefusal} from './slices/thunk-helpers';

const MODELS = [{device: '046d:085c', product: 'C922 Pro Stream Webcam', name: 'Logitech C922', camera_ids: ['a']}];
const refused = (code: string) => serializeRefusal(refusalError('refused', {detail: {code, message: 'refused', models: MODELS}}));

test('a refused connect, auto-apply or realtime start with camera-unchecked opens the pop-up with its models', () => {
    const connect = camerasConnectOrUpdate.rejected(null, 'r1', {retryFailed: false});
    assert.deepEqual(cameraUnchecked({...connect, error: refused('camera-unchecked')}), {action: 'connect', models: MODELS});
    const realtime = applyRealtimePipeline.rejected(null, 'r2', {} as never);
    assert.deepEqual(cameraUnchecked({...realtime, error: refused('camera-unchecked')}), {action: 'realtime', models: MODELS});
});

test('any other refusal, or the same refusal of another action, opens nothing', () => {
    for (const code of ['pipelines-running', 'start-check-required', 'quick-check-running']) {
        const action = camerasConnectOrUpdate.rejected(null, 'r1', undefined);
        assert.equal(cameraUnchecked({...action, error: refused(code)}), null);
        assert.equal(refused(code).models, undefined, 'only the 409 camera-unchecked keeps its models');
    }
    assert.equal(cameraUnchecked({type: 'other/rejected', error: refused('camera-unchecked')}), null);
});
