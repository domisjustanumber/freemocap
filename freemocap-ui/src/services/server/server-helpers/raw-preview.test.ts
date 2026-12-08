import assert from 'node:assert/strict';
import {test} from 'node:test';
import {encode} from 'cbor-x';
import {TransportService} from '../transport/TransportService';
import {CURRENT_VERSION, FrameMessageSchema, type FrameMessage} from '../transport/message-contract';
import {workerDataStore} from '@/components/viewport3d/WorkerDataStore';

test('self-contained raw frame delivers image and clears processed geometry without any apply state', () => {
    const service = new TransportService({url: 'ws://unused.invalid'});
    const source = FrameMessageSchema.parse({kind: 'frame', version: CURRENT_VERSION, timestamp: 1, sequence: 1,
        frame_number: 1, model_sequence: 0, convention: {units: 'mm', handedness: 'right', up_axis: '+Z', forward_axis: '+Y', rotation_frame: 'world', rotation_form: 'quaternion_wxyz'},
        cameras: [], models: [{model_id: 'subject', segments: [], landmarks: [{name: 'wrist'}], connections: []}],
        instances: [{instance_id: 0, model_id: 'subject', fitted_scale_mm: null, channels: [{kind: 'LANDMARKS_3D', columns: ['x', 'y', 'z'], data: new Uint8Array(Float32Array.from([1, 2, 3]).buffer)}]}],
        trackers: [], image: new Uint8Array([1, 2, 3])});
    const images: number[] = [], failures: unknown[] = [];
    service.subscribeToProtocolErrors(error => failures.push(error));
    service.subscribeToModelFrames(models => workerDataStore.dispatch('modelFrames', models));
    service.subscribeToKeypoints(points => workerDataStore.dispatch('keypoints', {pointNames: points.names, pointSources: points.sources}));
    service.subscribeToImages((_, number) => images.push(number));
    const dispatch = (frame: FrameMessage) => {const bytes = encode(frame); service['dispatchBytes'](bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);};
    workerDataStore.dispatch('livePresentation', true);
    try {
        dispatch(source);
        assert.equal(workerDataStore.getLatestModelFrames()?.length, 1);
        dispatch({...source, frame_number: 2, sequence: 2, models: [], instances: [], trackers: []});
        assert.deepEqual(failures, []); assert.deepEqual(images, [1, 2]);
        assert.deepEqual(workerDataStore.getLatestModelFrames(), []);
        assert.deepEqual(workerDataStore.getLatestKeypoints()?.pointNames, []);
    } finally {workerDataStore.dispatch('presentationReset', null);}
});
