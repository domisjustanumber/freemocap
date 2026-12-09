// The playback data load: one download of the recording Parquet for each manifest revision. It gives the 3D scene
// channels, as before, and the tracked 2D points (OVERLAY_2D) for the tiles of a take (ADR-QCY3), as Float32.
import {serverResourceResponse} from '@/services/server/sdk';
import {decodePlaybackParquet, decodeRecordingParquet, RecordingChannelKind, type PlaybackChannelData} from './playback-parquet';
import {PlaybackLoadRequestSchema, type PlaybackLoadResult} from './playback-parquet-messages';
import type {TrackedPointChannel} from '@/components/playback/tracked-points';

const workerScope = self as unknown as Worker;
const SCENE_KINDS = new Set<string>(Object.values(RecordingChannelKind));
const TRACKED_POINTS_KIND = 'OVERLAY_2D';

self.addEventListener('message', (event: MessageEvent<unknown>) => {
    void load(event.data);
});

async function load(input: unknown): Promise<void> {
    try {
        const {url, manifest} = PlaybackLoadRequestSchema.parse(input);
        const response = await serverResourceResponse(url, {cache: 'no-store'});
        if (!response.ok) throw new Error(`Unable to load recording data: ${await response.text()}`);
        if (response.headers.get('ETag') !== `"${manifest.revision}"`) {
            throw new Error('Recording changed; reload the playback manifest');
        }
        const file = await response.arrayBuffer();
        let runs: Record<number, PlaybackChannelData[]>;
        const overlays: Record<number, TrackedPointChannel[]> = {};
        try {
            const decoded = await decodeRecordingParquet(file, manifest,
                {selectChannel: channel => SCENE_KINDS.has(channel.kind) || channel.kind === TRACKED_POINTS_KIND});
            runs = {};
            for (const [runId, channels] of Object.entries(decoded)) {
                runs[Number(runId)] = channels.filter(item => SCENE_KINDS.has(item.channel.kind));
                overlays[Number(runId)] = channels.filter(item => item.channel.kind === TRACKED_POINTS_KIND)
                    .map(item => ({channel: item.channel, frame_numbers: item.frame_numbers, values: new Float32Array(item.values)}));
            }
        } catch (failure) {
            // 2D points that do not decode must not stop the 3D view: decode the scene channels only
            console.warn('Decode with the tracked 2D points failed; decoding the 3D channels only', failure);
            runs = await decodePlaybackParquet(file, manifest);
        }
        const transfers: ArrayBuffer[] = [];
        for (const channels of [...Object.values(runs), ...Object.values(overlays)]) {
            for (const channel of channels) transfers.push(channel.values.buffer as ArrayBuffer);
        }
        const result: PlaybackLoadResult & {overlays: typeof overlays} = {success: true, runs, overlays};
        workerScope.postMessage(result, transfers);
    } catch (error) {
        const result: PlaybackLoadResult = {
            success: false, message: error instanceof Error ? error.message : String(error),
        };
        workerScope.postMessage(result);
    }
}
