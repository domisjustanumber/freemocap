// `SkeletonOverlayRenderer` draws the `connections` of a detection layer when the layer has no connection groups. It
// draws a pair only when the layer has both names. A line takes the style of its end points by name (face, hand, left,
// right). Each detection dot has a fill in `pointColor` and a 2 px outline in `pointStroke`; the radii do not change
// (ADR-2MN9).
// `SkeletonOverlayRenderer.draw` draws in the draw callback of the tile, on the main thread, with the scale
// `info.width / image_width` and `info.height / image_height`. It has no canvas and draws no image. A frame with no
// observation draws no overlay. The skeleton toggle redraws each tile with its current image. The renderer draws no
// statistics box, in the live preview and in the playback of a take, and `draw` returns the counts of the keypoints
// and landmarks that it drew (ADR-PKC9).
// The points of the charuco detector (the detection layer with tracker id `charuco`) are not skeleton keypoints: they
// do not count in `keypoints`. `charucoCorners` counts the seen "CharucoCorner-<n>" rows of that layer (a finite x and
// y; the "ArucoMarkerCorner-..." rows do not count). It is null when the frame has no charuco layer (ADR-6GRW).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {appendOverlay, type SkeletonObservation} from './skeleton-types';
import {SkeletonOverlayRenderer} from './skeleton-overlay-renderer';
import {OverlayLayer, type OverlayFrame} from '../../transport/frame-types';

const observation = (): SkeletonObservation => ({camera_id: 'camera', frame_number: 8, image_width: 100, image_height: 100,
    pointLayers: [], landmarkLayers: [], boxLayers: []});
const points = (layer: OverlayLayer, x = 10): OverlayFrame => ({cameraId: 'camera', frameNumber: 8, layer,
    names: ['left_wrist', 'right_wrist'], columns: ['visibility', 'y', 'x'], data: new Float32Array([1, 20, x, NaN, 40, 30])});

test('camera aggregation preserves multiple numerical layers and companion connections without scalar objects', () => {
    const value = observation(), first = points(OverlayLayer.DETECTIONS), second = points(OverlayLayer.DETECTIONS, 99);
    const landmarks = points(OverlayLayer.REPROJECTIONS), connections = [['left_wrist', 'right_wrist']] as const;
    appendOverlay(value, first); appendOverlay(value, second); appendOverlay(value, landmarks, connections);
    assert.equal(value.pointLayers.length, 2);
    assert.equal(value.pointLayers[0].data, first.data); assert.equal(value.pointLayers[1].data, second.data);
    assert.equal(value.landmarkLayers[0].connections, connections);
    const worker = structuredClone(value);
    assert.ok(worker.pointLayers[0].data instanceof Float32Array);
    assert.deepEqual(worker.landmarkLayers[0].values.data, landmarks.data);
    assert.equal(first.data.byteLength, 24, 'image transfer does not detach numerical overlay storage');
});

test('camera renderer reads declared columns, reuses prepared indices, and preserves box provenance', () => {
    const calls: {name: string; args: unknown[]; color: unknown}[] = [];
    const context = new Proxy({} as Record<string, unknown>, {get(target, name: string) {
        if (name in target) return target[name];
        return (...args: unknown[]) => calls.push({name, args, color: target.strokeStyle});
    }}) as unknown as CanvasRenderingContext2D;
    {
        const renderer = new SkeletonOverlayRenderer(), value = observation();
        appendOverlay(value, points(OverlayLayer.DETECTIONS));
        appendOverlay(value, points(OverlayLayer.REPROJECTIONS), [['left_wrist', 'right_wrist']]);
        appendOverlay(value, {cameraId: 'camera', frameNumber: 8, layer: OverlayLayer.BOXES, names: ['body', 'body/right_hand', 'body/left_hand'],
            columns: ['detector_ran', 'confidence', 'y2', 'x2', 'y1', 'x1'],
            data: new Float32Array([1, 0.75, 40, 30, 20, 10, 0, 0.5, 80, 70, 60, 50, 1, NaN, NaN, NaN, NaN, NaN])});
        assert.deepEqual(renderer.draw(context, value, 100, 100), {keypoints: 2, landmarks: 2, charucoCorners: null}, 'the counts of the drawn points');
        // The tile draws the image and owns the canvas: one frame is the overlay calls only, in one save/restore.
        assert.equal(calls[0].name, 'save'); assert.equal(calls.at(-1)!.name, 'restore');
        assert.equal(calls.filter(call => ['drawImage', 'clearRect', 'transferToImageBitmap'].includes(call.name)).length, 0);
        assert.equal(calls.length, 26, 'the overlay calls only: no clearRect, no drawImage and no statistics box (ADR-PKC9)');
        assert.equal(calls.filter(call => call.name === 'fillRect').length, 0, 'no statistics box on the image');
        assert.ok(!calls.some(call => call.name === 'fillText' && /keypoints|landmarks|frame/.test(String(call.args[0]))));
        const arcs = calls.filter(call => call.name === 'arc');
        assert.deepEqual(arcs.slice(0, 4).map(call => call.args.slice(0, 2)), [[10, 20], [30, 40], [10, 20], [30, 40]]);
        assert.deepEqual(calls.find(call => call.name === 'moveTo')!.args, [10, 20]);
        assert.deepEqual(calls.find(call => call.name === 'lineTo')!.args, [30, 40]);
        assert.deepEqual(calls.filter(call => call.name === 'strokeRect').map(call => [call.args, call.color]),
            [[[10, 20, 20, 20], '#00FF00'], [[50, 60, 20, 20], '#FF8C00']]);
        assert.ok(calls.some(call => call.name === 'fillText' && String(call.args[0]).startsWith('body/right_hand')),
            'hand crop is labeled and drawn even without hand keypoints');
        const prepared = renderer['preparedLayers'][1];
        renderer['drawSkeletonOverlay'](structuredClone(value));
        assert.equal(renderer['preparedLayers'][1], prepared, 'worker-cloned unchanged labels reuse cached indices');
        const changed = structuredClone(value); changed.landmarkLayers[0].connections = [];
        renderer['drawSkeletonOverlay'](changed);
        assert.notEqual(renderer['preparedLayers'][1], prepared);
        changed.pointLayers[0].data = new Float32Array(5);
        assert.throws(() => renderer['drawSkeletonOverlay'](changed));
        assert.equal(calls.at(-1)!.name, 'restore', 'malformed data cannot leak saved canvas state');

        const shared: OverlayFrame = {cameraId: 'camera', frameNumber: 9, layer: OverlayLayer.DETECTIONS,
            names: ['body'], columns: ['x', 'y', 'visibility', 'x1', 'y1', 'x2', 'y2', 'confidence', 'detector_ran'],
            data: new Float32Array([2, 3, 1, 10, 20, 30, 40, 0.75, 1])};
        const detections = observation(); appendOverlay(detections, shared);
        renderer['drawSkeletonOverlay'](detections);
        const detectionLayout = renderer['preparedLayers'][0];
        const boxes = observation(); appendOverlay(boxes, {...shared, layer: OverlayLayer.BOXES});
        calls.length = 0;
        renderer['drawSkeletonOverlay'](boxes);
        assert.notEqual(renderer['preparedLayers'][0], detectionLayout, 'layer kind is part of the prepared layout identity');
        assert.deepEqual(calls.find(call => call.name === 'strokeRect')!.args, [10, 20, 20, 20]);

        const hands = observation();
        appendOverlay(hands, {cameraId: 'camera', frameNumber: 10, layer: OverlayLayer.DETECTIONS,
            trackerId: 'hand-3', handedness: 'right', names: ['right_hand/wrist'], columns: ['x', 'y', 'visibility'],
            data: Float32Array.from([10, 15, 1])});
        renderer['drawSkeletonOverlay'](hands);
        assert.ok(calls.some(call => call.name === 'fillText' && call.args[0] === 'hand-3 · right'));

        const arbitrary = observation();
        appendOverlay(arbitrary, {cameraId: 'camera', frameNumber: 10, layer: OverlayLayer.DETECTIONS,
            names: ['rear_corner', 'front_corner'], columns: ['x', 'y', 'visibility'],
            data: Float32Array.from([2, 3, .9, 8, 9, .8]),
            connectionGroups: [{name: 'outer_edge', pairs: [['rear_corner', 'front_corner']], color: '#abcdef'}]});
        calls.length = 0;
        renderer['drawSkeletonOverlay'](arbitrary);
        assert.deepEqual(calls.find(call => call.name === 'moveTo')!.args, [2, 3]);
        assert.deepEqual(calls.find(call => call.name === 'lineTo')!.args, [8, 9]);
        assert.equal(calls.find(call => call.name === 'stroke')!.color, '#abcdef');
        const arbitraryLayout = renderer['preparedLayers'][0];
        assert.equal(arbitraryLayout.styles[0].pointRadius, arbitraryLayout.styles[1].pointRadius,
            'arbitrary model identities do not trigger anatomical style heuristics');
        renderer['drawSkeletonOverlay'](structuredClone(arbitrary));
        assert.equal(renderer['preparedLayers'][0], arbitraryLayout, 'repeated self-describing groups reuse prepared indices');
        const recolored = structuredClone(arbitrary);
        recolored.pointLayers[0].connectionGroups![0].color = '#123456';
        renderer['drawSkeletonOverlay'](recolored);
        assert.notEqual(renderer['preparedLayers'][0], arbitraryLayout, 'connection metadata changes invalidate prepared styles');

        const body = observation();
        appendOverlay(body, {cameraId: 'camera', frameNumber: 11, layer: OverlayLayer.DETECTIONS, trackerId: 'rtmpose',
            names: ['left_wrist', 'face/0'], columns: ['x', 'y', 'visibility'],
            data: Float32Array.from([2, 3, .9, 8, 9, .8]),
            connections: [['left_wrist', 'face/0'], ['left_wrist', 'absent_point']]});
        calls.length = 0;
        renderer['drawSkeletonOverlay'](body);
        assert.deepEqual(calls.filter(call => call.name === 'lineTo').map(call => call.args), [[8, 9]],
            'a body detector draws the connections of its model, only where both points are in the layer');
        assert.equal(calls.find(call => call.name === 'stroke')!.color, 'rgba(68, 136, 255, 0.6)');
        const bodyLayout = renderer['preparedLayers'][0];
        assert.deepEqual(bodyLayout.styles.map(style => style.pointRadius), [4, 1], 'a body detector keeps its anatomical radii');
        const fills = calls.map((call, index) => [call.name, calls[index + 1]?.name, calls[index + 1]?.color]).filter(([name]) => name === 'fill').slice(0, 2);
        assert.deepEqual(fills, [['fill', 'stroke', '#0044AA'], ['fill', 'stroke', '#AA9900']], 'each detection dot has its outline');
    }
});

test('camera renderer scales the observation space to the shown image', () => {
    const arcs: number[][] = [];
    const context = new Proxy({} as Record<string, unknown>, {get(target, name: string) {
        if (name in target) return target[name];
        return (...args: number[]) => {if (name === 'arc') arcs.push(args.slice(0, 2));};
    }}) as unknown as CanvasRenderingContext2D;
    const value = observation(); // image_width 100, image_height 100
    appendOverlay(value, {cameraId: 'camera', frameNumber: 8, layer: OverlayLayer.DETECTIONS, names: ['nose'],
        columns: ['x', 'y', 'visibility'], data: Float32Array.from([10, 20, 1])});
    new SkeletonOverlayRenderer().draw(context, value, 50, 200);
    assert.deepEqual(arcs[0], [5, 40], 'scale = shown size / observation size, on each axis (prepareCanvas rule)');
});

test('the charuco points count on the charuco line and not as keypoints (ADR-6GRW)', () => {
    const context = new Proxy({} as Record<string, unknown>, {get: (target, name: string) => name in target ? target[name] : () => {}}) as unknown as CanvasRenderingContext2D;
    const value = observation();
    appendOverlay(value, points(OverlayLayer.DETECTIONS));
    appendOverlay(value, {cameraId: 'camera', frameNumber: 8, layer: OverlayLayer.DETECTIONS, trackerId: 'charuco',
        names: ['CharucoCorner-0', 'CharucoCorner-1', 'CharucoCorner-2', 'ArucoMarkerCorner-0-0'], columns: ['x', 'y', 'visibility'],
        data: new Float32Array([1, 2, 1, NaN, NaN, NaN, 5, 6, 1, 7, 8, 1])});
    assert.deepEqual(new SkeletonOverlayRenderer().draw(context, value, 100, 100), {keypoints: 2, landmarks: 0, charucoCorners: 2},
        'two seen inner corners; the marker corner and the board points are not keypoints');
    const unseen = observation();
    appendOverlay(unseen, {cameraId: 'camera', frameNumber: 8, layer: OverlayLayer.DETECTIONS, trackerId: 'charuco',
        names: ['CharucoCorner-0'], columns: ['x', 'y', 'visibility'], data: new Float32Array([NaN, NaN, NaN])});
    assert.deepEqual(new SkeletonOverlayRenderer().draw(context, unseen, 100, 100), {keypoints: 0, landmarks: 0, charucoCorners: 0},
        'a charuco block with no seen corner gives 0, not null');
});
