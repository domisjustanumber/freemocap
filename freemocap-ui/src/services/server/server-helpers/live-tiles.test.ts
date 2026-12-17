// The live preview draws through the shared tile (ADR-PKC9):
// - Each camera view of @skellycam/cameras makes a `Tile` on its canvas and gives it to `setTile` of the camera host,
//   and closes it at unmount. The tile draws no label: the camera line is in the `bottomLeft` slot of the host.
// - For each image payload, `LiveTiles.present` calls `tile.update` for each attached camera with the JPEG view,
//   `rotationCwDeg: 0` (the server sends upright images), and as `drawData` the overlay of the same frame. No worker.
// - The tile draws none of its own texts (`label`, `rateText`, `cameraState` and `mark` are `null`).
// - "D:" counts the tile updates that resolve as `drawn`. The frame acknowledgement keeps `displayImageSizes` from the
//   tile canvases. `tools/hardware-ui-entry.ts` measures the tile updates; `tools/hardware-ui.mjs` requires a drawn
//   image of each camera. The worker pipeline files that ADR-783D removed stay removed.
// The charuco line (ADR-6GRW):
// - While the tile draws a block of the charuco detector, the camera view shows "Charuco <squares_x>x<squares_y> · <seen>
//   of <total> inner corners" (`charucoStatsText`; "inner corners", ADR-SC19), or "Charuco <squares_x>x<squares_y> · not seen" when no corner is seen.
//   <total> is the count of inner corners, (squares_x - 1) x (squares_y - 1). The board is `charuco_board` of the
//   applied real-time config (`pipelineConfig.camera_node_config`). Without a board (a page that opened while the
//   pipeline already ran), the line has no size and no total: "Charuco · <seen> inner corners".
// - With no charuco block, or while the overlay is hidden, there is no charuco line.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Tile, type DecodedImage, type TileUpdate} from '@skellycam/player';
import {LiveTiles, charucoStatsText, overlayStatsText} from './live-tiles';
import {appendOverlay, type SkeletonObservation} from './image-overlay/skeleton-types';
import {OverlayLayer} from '../transport/frame-types';

type Camera = {id: string; index: number; width: number; height: number; jpeg: Uint8Array};

/** An image payload in the layout of SkellyCam's encode_image_payload (see @freemocap/client images). */
function imagePayload(frameNumber: number, cameras: Camera[]): ArrayBuffer {
    const size = 24 + cameras.reduce((total, camera) => total + 56 + camera.jpeg.length, 0) + 24;
    const bytes = new Uint8Array(size), view = new DataView(bytes.buffer);
    const header = (offset: number, type: number): void => {
        view.setUint8(offset, type);
        view.setBigInt64(offset + 8, BigInt(frameNumber), true);
        view.setInt32(offset + 16, cameras.length, true);
    };
    header(0, 0);
    let offset = 24;
    for (const camera of cameras) {
        view.setUint8(offset, 1);
        view.setBigInt64(offset + 8, BigInt(frameNumber), true);
        bytes.set(new TextEncoder().encode(camera.id), offset + 16);
        [camera.index, camera.width, camera.height, 3, camera.jpeg.length].forEach((value, field) =>
            view.setInt32(offset + 32 + field * 4, value, true));
        bytes.set(camera.jpeg, offset + 56);
        offset += 56 + camera.jpeg.length;
    }
    header(offset, 2);
    return bytes.buffer;
}

function observation(cameraId: string, frameNumber: number, width: number, height: number, x: number, y: number): SkeletonObservation {
    const value: SkeletonObservation = {camera_id: cameraId, frame_number: frameNumber, image_width: width, image_height: height,
        pointLayers: [], landmarkLayers: [], boxLayers: []};
    appendOverlay(value, {cameraId, frameNumber, layer: OverlayLayer.DETECTIONS, names: ['nose'], columns: ['x', 'y', 'visibility'],
        data: Float32Array.from([x, y, 1])});
    return value;
}

/** A 2D context that records its calls and keeps a save/restore stack of its properties. */
function recordingContext(): {ctx: CanvasRenderingContext2D; calls: {name: string; args: unknown[]}[]} {
    const calls: {name: string; args: unknown[]}[] = [];
    const stack: Record<string, unknown>[] = [];
    const ctx = new Proxy({lineDashOffset: 0} as Record<string, unknown>, {get(target, name: string) {
        if (name === 'save') return () => {calls.push({name, args: []}); stack.push({...target});};
        if (name === 'restore') return () => {
            calls.push({name, args: []});
            const top = stack.pop();
            if (top) {for (const key of Object.keys(target)) delete target[key]; Object.assign(target, top);}
        };
        if (name in target) return target[name];
        return (...args: unknown[]) => calls.push({name, args});
    }});
    return {ctx: ctx as unknown as CanvasRenderingContext2D, calls};
}

test('one image payload gives each camera tile its JPEG view and the overlay of the same frame', () => {
    const tiles = new LiveTiles();
    const updates = new Map<string, TileUpdate>();
    const fakeTile = (id: string) => ({update: (u: TileUpdate) => {updates.set(id, u); return Promise.resolve('drawn');},
        setOptions() {}}) as unknown as Tile;
    for (const id of ['a', 'b']) tiles.attach(id, fakeTile(id), {clientWidth: 0, clientHeight: 0} as HTMLCanvasElement);
    const cameras: Camera[] = [
        {id: 'a', index: 0, width: 4, height: 2, jpeg: Uint8Array.from([1, 2, 3])},
        {id: 'b', index: 1, width: 2, height: 4, jpeg: Uint8Array.from([4, 5])},
        {id: 'c', index: 2, width: 2, height: 2, jpeg: Uint8Array.from([6])},
    ];
    const payload = imagePayload(7, cameras);
    const current = new Map([['a', observation('a', 7, 4, 2, 1, 1)], ['b', observation('b', 7, 2, 4, 1, 1)]]);
    const overlays = new Map([[6, new Map([['a', observation('a', 6, 4, 2, 0, 0)]])], [7, current]]);

    const result = tiles.present(payload, overlays, () => {}, 1234.5);

    assert.equal(result, 7, 'an image of a camera with no view is left out');
    assert.deepEqual([...updates.keys()], ['a', 'b']);
    for (const [id, u] of updates) {
        assert.equal(u.jpeg!.buffer, payload, 'the JPEG is a view of the payload, not a copy');
        assert.deepEqual([...u.jpeg!], [...cameras.find(camera => camera.id === id)!.jpeg]);
        assert.equal(u.drawData, current.get(id), 'the overlay of the same frame');
        assert.equal(u.rotationCwDeg, 0, 'the server sends an upright JPEG');
        assert.deepEqual([u.label, u.rateText, u.cameraState, u.mark], [null, null, null, null], 'the tile texts stay off');
        assert.equal(u.receivedAtMs, 1234.5, 'the start of receive_to_draw: the frame loop takes the frame');
    }
});

test('a turned camera draws its upright overlay unstretched, a layer toggle redraws, and a raw frame clears old detections', async () => {
    // A camera turned 90 degrees: the server sends the upright 720 x 1280 JPEG and overlay points in that space.
    const {ctx, calls} = recordingContext();
    const canvas = {clientWidth: 360, clientHeight: 640, width: 0, height: 0, title: '', getContext: () => ctx} as unknown as HTMLCanvasElement;
    const decode = async (): Promise<DecodedImage> => ({displayWidth: 720, displayHeight: 1280, close() {}});
    const tile = new Tile(canvas, {}, {decode});
    const tiles = new LiveTiles();
    tiles.attach('portrait', tile, canvas);
    let drawn: (frame: number) => void = () => {};
    const present = (frame: number, overlays: Map<number, Map<string, SkeletonObservation>>) => new Promise<number>(resolve => {
        drawn = resolve;
        tiles.present(imagePayload(frame, [{id: 'portrait', index: 0, width: 720, height: 1280, jpeg: Uint8Array.from([255, 216])}]),
            overlays, frameNumber => drawn(frameNumber));
    });
    const nose = (): number[][] => calls.filter(call => call.name === 'arc').map(call => (call.args as number[]).slice(0, 2))
        .filter(([x, y]) => x > 100 || y > 100);

    calls.length = 0;
    assert.equal(await present(1, new Map([[1, new Map([['portrait', observation('portrait', 1, 720, 1280, 360, 640)]])]])), 1);
    assert.deepEqual(calls.find(call => call.name === 'drawImage')!.args.slice(1), [-180, -320, 360, 640]);
    assert.deepEqual(calls.find(call => call.name === 'setTransform' && call.args[0] === 0.5)!.args, [0.5, 0, 0, 0.5, 0, 0]);
    assert.deepEqual(nose(), [[360, 640]], 'scale 1: the tile was not turned again (90 degrees would give x 640)');
    assert.deepEqual(tiles.getDisplaySizes(), {portrait: {width: 360, height: 640}});
    assert.equal(tiles.getStatsText('portrait'), '1 keypoints · frame 1', 'the statistics of the drawn overlay');
    assert.ok(!calls.some(call => call.name === 'fillText' && /keypoints/.test(String(call.args[0]))), 'no statistics box on the image');

    calls.length = 0;
    tiles.setSkeletonVisible(false);
    assert.equal(calls.filter(call => call.name === 'drawImage').length, 1, 'the toggle redraws with no new frame');
    assert.deepEqual(nose(), []);
    assert.equal(calls.filter(call => call.name === 'fillText').length, 0, 'no text on the image when hidden');
    assert.equal(tiles.getStatsText('portrait'), null, 'no statistics line while the overlay is hidden');
    calls.length = 0;
    tiles.setSkeletonVisible(true);
    assert.deepEqual(nose(), [[360, 640]]);

    calls.length = 0;
    assert.equal(await present(2, new Map()), 2);
    assert.equal(calls.filter(call => call.name === 'drawImage').length, 1);
    assert.equal(calls.filter(call => call.name === 'arc' || call.name === 'fillText').length, 0,
        'a frame with no observation draws no detections of an earlier frame');
    assert.equal(tiles.getStatsText('portrait'), null, 'no statistics line for a frame with no observation');
    assert.equal(overlayStatsText({keypoints: 133}, 42), '133 keypoints · frame 42');
    tile.close();
});

test('the charuco line gives the board size and the seen inner corners while the tile draws a charuco block (ADR-6GRW)', () => {
    assert.equal(charucoStatsText(8, {squares_x: 5, squares_y: 3}), 'Charuco 5x3 · 8 of 8 inner corners');
    assert.equal(charucoStatsText(0, {squares_x: 5, squares_y: 3}), 'Charuco 5x3 · not seen');
    assert.equal(charucoStatsText(3, undefined), 'Charuco · 3 inner corners', 'no board: no size and no total');

    let draw: ((ctx: CanvasRenderingContext2D, info: unknown) => void) | undefined;
    const tile = {update: () => Promise.resolve('drawn'), setOptions(options: {draw?: typeof draw}) {draw = options.draw ?? draw;}} as unknown as Tile;
    const tiles = new LiveTiles();
    tiles.attach('a', tile, {clientWidth: 0, clientHeight: 0} as HTMLCanvasElement);
    const {ctx} = recordingContext();
    const board = {squares_x: 5, squares_y: 3};
    const value = observation('a', 3, 100, 100, 1, 1);
    appendOverlay(value, {cameraId: 'a', frameNumber: 3, layer: OverlayLayer.DETECTIONS, trackerId: 'charuco',
        names: ['CharucoCorner-0', 'CharucoCorner-1'], columns: ['x', 'y', 'visibility'], data: Float32Array.from([1, 1, 1, NaN, NaN, NaN])});
    draw!(ctx, {data: value, width: 100, height: 100});
    assert.equal(tiles.getCharucoText('a', board), 'Charuco 5x3 · 1 of 8 inner corners');
    assert.equal(tiles.getStatsText('a'), '1 keypoints · frame 3', 'the board points are not in the keypoints');
    draw!(ctx, {data: observation('a', 4, 100, 100, 1, 1), width: 100, height: 100});
    assert.equal(tiles.getCharucoText('a', board), null, 'no charuco block: no charuco line');
    assert.equal(tiles.getCharucoText('b', board), null, 'no tile: no charuco line');
});

test('setTile of the camera host attaches a tile with no label of its own and detaches it with null', () => {
    const tiles = new LiveTiles();
    const options: {showLabel?: boolean}[] = [];
    const tile = {update: () => Promise.resolve('drawn'), setOptions: (value: {showLabel?: boolean}) => options.push(value)} as unknown as Tile;
    tiles.setTile('a', tile, {clientWidth: 4, clientHeight: 3} as HTMLCanvasElement);
    assert.equal(options[0].showLabel, false);
    assert.deepEqual(Object.keys(tiles.getDisplaySizes()), ['a']);
    tiles.setTile('a', null, null);
    assert.deepEqual(tiles.getDisplaySizes(), {});
});
