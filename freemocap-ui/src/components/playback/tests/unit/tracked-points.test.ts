// The playback of a take draws the tracked 2D points of the selected run (ADR-QCY3):
// - Each camera tile draws the tracked 2D points of a tracking run and the lines between them, with the renderer of the
//   live preview (`SkeletonOverlayRenderer`) in the draw callback of the shared tile. It draws no Charuco corners, no
//   projected 3D points and no boxes, and shows no statistics.
// - The tiles show the points of the run that the 3D viewport shows. `RecordingPlaybackProvider` gives
//   `onTrackedPoints` the 2D channels of its selected run. A run change (`selectRun`), a new manifest revision and a
//   reload replace the points. While the data loads, the value is `null`. The tiles have no run choice of their own.
// - The playback settings of a take have the switch "Show tracked points", on by default. It only hides or shows the
//   points. "Show frame overlays" keeps its job in a take: the tile label. Only `useTakeController` sets the optional
//   `showTrackedPoints`. The provider loads a new manifest only while the 3D view or the switch is on
//   (`loadsForTrackedPoints`).
// - A tile keys the points on the row of the image that it shows (`info.row` of the draw callback), not on the frame
//   of the controls. The row goes through the `frame_numbers` of the channel, never the array index. A row with no
//   frame number draws no points.
// - A take with no tracking run, or a selected run with no 2D points, draws no points and shows no message. The tiles
//   do not use the base run.
// - A tile finds its channels with no guess: the file name of the camera of the player (`CameraState.name`), then the
//   item of `run.media` with that `video_filename`, then its `timeline.source` `camera:<id>`, then each `OVERLAY_2D`
//   channel with `reference_frame` `camera:<id>:image`. A tile with no match draws no points. The saved point names
//   lose their stage prefix up to the first `.`, so the `tracker_connections` of the models of the run name them.
// - The renderer draws each point with a finite x and y and does not read `visibility`. A point that was not detected
//   has null x and y, and it does not draw.
// - There is no new server route. The playback data worker downloads the Parquet one time for each manifest revision
//   and decodes the scene channels and the `OVERLAY_2D` channels in one `decodeRecordingParquet` call. The 2D values
//   are `Float32Array`. When that decode fails, the worker decodes the scene channels only.
// - The saved 2D values are pixels of the stored frame, before `display_rotation`. The tile turns the stored image
//   clockwise by `CameraState.rotation` and calls the draw callback in upright pixels. `turnToUpright` turns the
//   points the same way. With `W` and `H` the upright width and height: 90 gives `x' = W - y`, `y' = x`; 180 gives
//   `x' = W - x`, `y' = H - y`; 270 gives `x' = y`, `y' = H - x`.
// - Accepted limits: a tile, with its points, can show the row one later than the 3D viewport and the frame label of
//   the controls. The whole Parquet loads for a long take, as for the 3D data.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Tile, type DecodedImage} from '@/player/index.ts';
import type {PlaybackRun} from '@/services/recording/playback-data';
import {channelsForCamera, frameIndex, loadsForTrackedPoints, stripStage, trackedPointsDraw, trackedPointsReader, turnToUpright,
    type TrackedPointChannel, type TrackedPoints, type TrackedPointsReader} from '../../tracked-points';

// A hand-made fixture in the shape of a saved run: two points, one line, frames 10 and 12 (no 11).
const camera = {name: 'synchronized_videos/take.cam1.mkv', rotation: 0 as const};
function run(runId: number): PlaybackRun {
    const timeline = (source: string) => ({sensor_group: 'g', source, frame_numbers: [0], timestamps_s: [0]});
    return {run_id: runId, model_sources: {}, channels: [], static_channels: [], timelines: [],
        models: [{model_id: 'm', tracker_connections: [['body/left_shoulder', 'body/right_shoulder']]}] as unknown as PlaybackRun['models'],
        media: [
            {video_source: 'synchronized', video_filename: 'take.cam0.mkv', nominal_fps: 30, timeline: timeline('camera:c0')},
            {video_source: 'synchronized', video_filename: 'take.cam1.mkv', nominal_fps: 30, timeline: timeline('camera:c1')},
        ] as PlaybackRun['media']};
}
function channel(cameraId: string, values: number[]): TrackedPointChannel {
    return {channel: {sensor_group: 'g', source: 'keypoint_model:x', reference_frame: `camera:${cameraId}:image`, kind: 'OVERLAY_2D',
        names: ['body.body/left_shoulder', 'body.body/right_shoulder'], components: {x: 'px', y: 'px', visibility: '1'}},
    frame_numbers: [10, 12], values: Float32Array.from(values)};
}
// frame 10: left shoulder (100, 50), right shoulder (110, 40); frame 12: left shoulder (300, 200), right shoulder not detected (null x and y)
const points = (runId = 0, shift = 0): TrackedPoints => ({run: run(runId), channels: [
    channel('c0', [1, 1, 1, 2, 2, 1, 3, 3, 1, 4, 4, 1]),
    channel('c1', [100 + shift, 50, 0.9, 110 + shift, 40, 0.2, 300 + shift, 200, 0.8, NaN, NaN, NaN]),
]});

test('a tile matches its channel through the video file name, the media timeline source and the image reference', () => {
    assert.deepEqual(channelsForCamera(points(), camera.name).map(item => item.channel.reference_frame), ['camera:c1:image']);
    assert.deepEqual(channelsForCamera(points(), 'synchronized_videos/take.cam9.mkv'), [], 'no match: no points');
    const noChannel = {run: run(0), channels: [points().channels[0]]};
    assert.equal(trackedPointsReader(noChannel, camera), null, 'a camera with no 2D channel in the run has no reader');
});

test('the stage prefix goes, and the connections name the stripped points', () => {
    assert.equal(stripStage('body.body/left_shoulder'), 'body/left_shoulder');
    assert.equal(stripStage('nose'), 'nose');
    const observation = trackedPointsReader(points(), camera)!(10, 1280, 720)!;
    const layer = observation.pointLayers[0];
    assert.deepEqual(layer.names, ['body/left_shoulder', 'body/right_shoulder']);
    assert.ok(layer.connections!.every(([a, b]) => layer.names.includes(a) && layer.names.includes(b)));
});

test('a row maps through the frame numbers, not the array index', () => {
    const index = frameIndex([10, 12]);
    assert.equal(index.get(10), 0);
    assert.equal(index.get(12), 1);
    assert.equal(index.get(11), undefined);
    const read = trackedPointsReader(points(), camera)!;
    assert.equal(read(0, 1280, 720), null, 'row 0 is not frame 10');
    assert.equal(read(11, 1280, 720), null, 'a missing row draws no points');
    assert.deepEqual([...read(12, 1280, 720)!.pointLayers[0].data.subarray(0, 2)], [300, 200]);
});

test('the rotation turns stored pixels to the upright image: 0, 90, 180, 270 degrees clockwise', () => {
    // a stored 1280 x 720 image; the point (100, 50)
    const turn = (rotation: 0 | 90 | 180 | 270, width: number, height: number) => {
        const out = new Float32Array(3);
        turnToUpright([100, 50, 0.5], out, rotation, width, height);
        return [...out];
    };
    assert.deepEqual(turn(0, 1280, 720), [100, 50, 0.5]);
    assert.deepEqual(turn(90, 720, 1280), [670, 100, 0.5]);
    assert.deepEqual(turn(180, 1280, 720), [1180, 670, 0.5]);
    assert.deepEqual(turn(270, 720, 1280), [50, 1180, 0.5]);
});

test('a row with a point that was not detected keeps it as NaN, and the observation is in upright pixels', () => {
    const observation = trackedPointsReader(points(), camera)!(12, 1280, 720)!;
    assert.deepEqual([observation.frame_number, observation.image_width, observation.image_height], [12, 1280, 720]);
    const data = [...observation.pointLayers[0].data];
    assert.deepEqual(data.slice(0, 3).map(value => Math.round(value * 10) / 10), [300, 200, 0.8]);
    assert.ok(data.slice(3).every(Number.isNaN));
});

/** A 2D context that records its calls and keeps a save/restore stack of its properties (as live-tiles.test.ts). */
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

function takeTile() {
    const {ctx, calls} = recordingContext();
    // the canvas is the image size: the tile draws at scale 1
    const canvas = {clientWidth: 1280, clientHeight: 720, width: 0, height: 0, title: '', getContext: () => ctx} as unknown as HTMLCanvasElement;
    const decode = async (): Promise<DecodedImage> => ({displayWidth: 1280, displayHeight: 720, close() {}});
    const tile = new Tile(canvas, {showLabel: false}, {decode});
    let reader: TrackedPointsReader | null = null;
    tile.setOptions({draw: trackedPointsDraw(() => reader)});
    const dots = (): number[][] => calls.filter(call => call.name === 'arc' && (call.args[2] as number) > 3)
        .map(call => (call.args as number[]).slice(0, 2));
    return {tile, calls, dots, setReader: (value: TrackedPointsReader | null) => {reader = value; tile.setOptions({});}};
}

test('the draw callback draws the points of the row of the shown image', async () => {
    const {tile, calls, dots, setReader} = takeTile();
    setReader(trackedPointsReader(points(), camera));
    calls.length = 0;
    await tile.update({jpeg: Uint8Array.from([255, 216]), rotationCwDeg: 0, label: null, rateText: null, cameraState: null, mark: null, row: 12});
    assert.deepEqual(dots(), [[300, 200]], 'row 12, not frame 10; the shoulder that was not detected draws nothing');
    calls.length = 0;
    await tile.update({jpeg: Uint8Array.from([255, 216]), rotationCwDeg: 0, label: null, rateText: null, cameraState: null, mark: null, row: 10});
    assert.deepEqual(dots(), [[100, 50], [110, 40]], 'the point of low visibility draws, as in the live preview');
    assert.equal(calls.filter(call => call.name === 'lineTo').length, 1, 'the line between the two points');
});

test('the switch hides and shows the points, and a run change replaces them, with no new image', async () => {
    const {tile, calls, dots, setReader} = takeTile();
    await tile.update({jpeg: Uint8Array.from([255, 216]), rotationCwDeg: 0, label: null, rateText: null, cameraState: null, mark: null, row: 10});
    calls.length = 0;
    setReader(trackedPointsReader(points(0), camera));
    assert.deepEqual(dots(), [[100, 50], [110, 40]]);
    calls.length = 0;
    setReader(null);   // the switch is off
    assert.deepEqual(dots(), []);
    assert.equal(calls.filter(call => call.name === 'drawImage').length, 1, 'the image draws again');
    calls.length = 0;
    setReader(trackedPointsReader(points(1, 500), camera));   // another run
    assert.deepEqual(dots(), [[600, 50], [610, 40]]);
});

test('with the 3D view hidden, the data load stays for a take while "Show tracked points" is on', () => {
    const setTrackedPoints = () => {};
    assert.equal(loadsForTrackedPoints({settings: {showTrackedPoints: true}, setTrackedPoints}), true);
    assert.equal(loadsForTrackedPoints({settings: {showTrackedPoints: false}, setTrackedPoints}), false, 'the switch is off');
    assert.equal(loadsForTrackedPoints({settings: {}}), false, 'the <video> player has no tracked points');
});
