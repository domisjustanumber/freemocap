// The tracked 2D points of the selected run on the tiles of a take (ADR-QCY3). The 3D data load keeps the
// OVERLAY_2D channels of the file it already downloads; each tile draws the points of the row of the image that it
// shows, with the renderer of the live preview, in the draw callback of the shared tile.
import {z} from 'zod';
import type {CameraState, TileDraw} from '@/player/index.ts';
import {RecordingChannelSchema, type PlaybackRun} from '@/services/recording/playback-data';
import {OverlayLayer, type OverlayFrame} from '@/services/server/transport/frame-types';
import {SkeletonOverlayRenderer} from '@/services/server/server-helpers/image-overlay/skeleton-overlay-renderer';
import type {SkeletonObservation} from '@/services/server/server-helpers/image-overlay/skeleton-types';

const COLUMNS = ['x', 'y', 'visibility'] as const;

/** One OVERLAY_2D channel of a run: Float32 values, frame by frame, `names x [x, y, visibility]` in stored pixels. */
export const TrackedPointChannelSchema = z.object({
    channel: RecordingChannelSchema, frame_numbers: z.array(z.number().int().nonnegative()), values: z.instanceof(Float32Array),
});
export type TrackedPointChannel = z.infer<typeof TrackedPointChannelSchema>;
/** The 2D channels of each run, by run ID. */
export const TrackedPointRunsSchema = z.record(z.string(), z.array(TrackedPointChannelSchema));

/** The tracked 2D points of the run that the 3D viewport shows. */
export interface TrackedPoints {run: PlaybackRun; channels: TrackedPointChannel[]}

/** The points of one tile for a camera-file row, sized to the shown upright image; null when the row has none. */
export type TrackedPointsReader = (row: number, width: number, height: number) => SkeletonObservation | null;

const fileName = (path: string): string => path.split(/[\\/]/).at(-1) ?? path;

/** The channels of the camera file `cameraName` (`synchronized_videos/<file>`), with no guess: the file name -> the
 *  media of the run -> its timeline source `camera:<id>` -> the reference frame `camera:<id>:image`. No match: []. */
export function channelsForCamera(points: TrackedPoints, cameraName: string): TrackedPointChannel[] {
    const media = points.run.media.find(item => fileName(item.video_filename) === fileName(cameraName));
    if (!media) return [];
    return points.channels.filter(item => item.channel.reference_frame === `${media.timeline.source}:image`);
}

/** A saved point name without its stage (`body.body/nose` -> `body/nose`), as the model connections name it. */
export const stripStage = (name: string): string => name.slice(name.indexOf('.') + 1);

/** The array index of each frame number; a run can start above frame 0 or miss a frame. */
export const frameIndex = (frameNumbers: readonly number[]): Map<number, number> =>
    new Map(frameNumbers.map((frame, index) => [frame, index]));

/** Copy the `[x, y, visibility]` points of `source` to `out`, turned from stored pixels to the upright image that the
 *  tile shows (`rotation` clockwise, SFF-829). `width` and `height` are the upright image size. */
export function turnToUpright(source: ArrayLike<number>, out: Float32Array, rotation: CameraState['rotation'], width: number, height: number): void {
    for (let i = 0; i < out.length; i += 3) {
        const x = source[i], y = source[i + 1];
        out[i] = rotation === 90 ? width - y : rotation === 180 ? width - x : rotation === 270 ? y : x;
        out[i + 1] = rotation === 90 ? x : rotation === 180 ? height - y : rotation === 270 ? height - x : y;
        out[i + 2] = source[i + 2];
    }
}

/** The reader of one tile, or null when the camera has no 2D channel in the run. The draw callback only looks up the
 *  row, copies it with the rotation into one array of each channel, and reuses one observation. */
export function trackedPointsReader(points: TrackedPoints, camera: Pick<CameraState, 'name' | 'rotation'>): TrackedPointsReader | null {
    const channels = channelsForCamera(points, camera.name);
    if (!channels.length) return null;
    const connections = points.run.models.flatMap(model => model.tracker_connections ?? []);
    const layers = channels.map(item => {
        const names = item.channel.names.map(stripStage);
        const frame: OverlayFrame = {cameraId: camera.name, layer: OverlayLayer.DETECTIONS, frameNumber: 0, names, columns: COLUMNS,
            data: new Float32Array(names.length * COLUMNS.length), connections};
        return {frame, rows: frameIndex(item.frame_numbers), values: item.values};
    });
    const observation: SkeletonObservation = {camera_id: camera.name, frame_number: 0, image_width: 0, image_height: 0,
        pointLayers: [], landmarkLayers: [], boxLayers: []};
    return (row, width, height) => {
        observation.pointLayers.length = 0;
        for (const {frame, rows, values} of layers) {
            const index = rows.get(row);
            if (index === undefined) continue;
            const stride = frame.data.length;
            turnToUpright(values.subarray(index * stride, (index + 1) * stride), frame.data, camera.rotation, width, height);
            frame.frameNumber = row;
            observation.pointLayers.push(frame);
        }
        if (!observation.pointLayers.length) return null;
        // the points are in upright image pixels: scale 1
        observation.frame_number = row; observation.image_width = width; observation.image_height = height;
        return observation;
    };
}

/** With the 3D view hidden, the 3D data load stays mounted (with no canvas) for the tracked points of a take while
 *  "Show tracked points" is on. The `<video>` player has no `setTrackedPoints`. */
export const loadsForTrackedPoints = (surface: {settings: {showTrackedPoints?: boolean}; setTrackedPoints?: unknown}): boolean =>
    !!surface.setTrackedPoints && !!surface.settings.showTrackedPoints;

/** The draw callback of a take tile: the points of `info.row`, the row of the shown image, from the current reader. */
export function trackedPointsDraw(reader: () => TrackedPointsReader | null): TileDraw {
    const renderer = new SkeletonOverlayRenderer();
    return (ctx, info) => {
        const observation = info.row === null ? null : reader()?.(info.row, info.width, info.height);
        if (observation) renderer.draw(ctx, observation, info.width, info.height);
    };
}
