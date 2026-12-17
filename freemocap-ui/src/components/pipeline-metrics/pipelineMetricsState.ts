import {stageOrdinal} from '@/components/pipeline-metrics/pipelineTaskTopology';
import type {RunTimingSnapshot, StageStats} from '@/services/server/server-helpers/pipeline-timing-types';
import type {CaptureStep, DelayStats} from '@/services/server/transport/message-contract';
import type {TileTimingSummary} from '@skellycam/player';

export type MetricsState = 'disconnected' | 'no-pipeline' | 'not-running' | 'timing-disabled' | 'ready';

/** What the window can show, from the current connection and the newest message of the chosen run only. */
export function metricsState(connected: boolean, run: RunTimingSnapshot | null): MetricsState {
    if (!connected) return 'disconnected';
    if (!run) return 'no-pipeline';
    if (!run.active) return 'not-running';
    return run.timingEnabled ? 'ready' : 'timing-disabled';
}

export function runLabel(run: Pick<RunTimingSnapshot, 'mode' | 'pipelineId' | 'cameraGroupId' | 'recordingName'>): string {
    return run.mode === 'realtime' ? `Real-time · camera group ${run.cameraGroupId}` : `Posthoc · ${run.recordingName ?? run.pipelineId}`;
}

/** The run a `#/pipeline-metrics?pipeline=<mode:pipeline_id>` hash asks the window to show. */
export function requestedRunKey(hash: string): string | null {
    const query = hash.indexOf('?');
    return query === -1 ? null : new URLSearchParams(hash.slice(query + 1)).get('pipeline');
}

export function sortStages(stages: readonly StageStats[]): StageStats[] {
    // Stable sort: stages of equal rank keep the order they ran in.
    return [...stages].sort((a, b) => stageOrdinal(a) - stageOrdinal(b));
}

export interface CameraToScreen {
    /** Connection id to the camera arrival of a frame to the page's acknowledgment of it (the server clock). */
    pages: [string, DelayStats][];
    /** False when no main window shares its tile timings. */
    tilesShared: boolean;
    /** The slowest camera tile's `receive_to_draw` (the page clock); null when no tile drew in the last second. */
    pageToScreen: {cameraId: string; stats: DelayStats} | null;
    /** The sum of the two medians; null unless exactly one page gets frames and a tile drew. */
    totalMs: number | null;
    /** Camera id to its `mkv_mux` step: it runs at the same time as the path to the screen. */
    diskWrite: [string, CaptureStep][];
}

/** Camera to screen from two measured parts on two clocks. Their medians add only as an approximation, so the total is
 *  labelled as a sum of medians; no percentile of the total exists. */
export function cameraToScreen(run: RunTimingSnapshot, tiles: readonly TileTimingSummary[] | null): CameraToScreen {
    const pages = Object.entries(run.cameraToPage);
    let pageToScreen: CameraToScreen['pageToScreen'] = null;
    for (const tile of tiles ?? []) {
        const delay = tile.delays.receive_to_draw;
        if (tile.camera_id && delay?.n && delay.p50_ms != null && (pageToScreen?.stats.p50_ms ?? -1) < delay.p50_ms) {
            pageToScreen = {cameraId: tile.camera_id, stats: delay};
        }
    }
    const pageMs = pages.length === 1 ? pages[0][1].p50_ms : null;
    return {
        pages, tilesShared: tiles !== null, pageToScreen,
        totalMs: pageMs != null && pageToScreen ? pageMs + pageToScreen.stats.p50_ms! : null,
        diskWrite: Object.entries(run.captureSteps).flatMap(([cameraId, steps]) =>
            steps.mkv_mux ? [[cameraId, steps.mkv_mux] as [string, CaptureStep]] : []),
    };
}
