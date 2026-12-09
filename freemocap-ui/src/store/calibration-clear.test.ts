// The UI reads the clear of the live calibration from the server (ADR-3C92):
// - The `state` of each `app_state` message has `calibration_cleared`, also when no pipeline runs. `calibration-slice.ts`
//   keeps the last observation of the server in `serverCalibrationCleared`, and sets `loadedCalibration` to null while
//   the server reports a clear. A default or a restored selection does not show while the server reports a clear.
//   When a reported clear ends, `calibration-selection-listener.ts` reads the server selection again with
//   `restoreCalibrationSelection`. The UI keeps no clear flag of its own.
// - In streaming mode, the control beside the calibration menu (icon `cancelcalibrate-icon`, tip "Clear calibration")
//   sends the explicit clear. It is disabled only when the UI has no connection to the server. The menu item "Load most
//   recent calibration TOML (default)" stays. Playback mode does not change.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {RealtimeAggregatorNodeConfig, RealtimePipelineConfig} from '@/store/slices/realtime/realtime-types';

const calibration = (path: string) => ({path, mtimeMs: 1, cameras: [], metadata: {
    board: {squares_x: 5, squares_y: 3, square_length_mm: 54, marker_length_ratio: 0.8, aruco_dictionary_enum: 0,
        aruco_marker_length_mm: 43},
    reprojection_error_px: 0.5, initial_cost: 1, final_cost: 0.1, n_iterations: 1, solver_time_seconds: 1,
    n_observations_used: 1, n_observations_rejected: 0, aligned: false, solver_method: null, recording_info: null,
    alignment_method: null, alignment_recording_id: null, alignment_result: null, transformation_history: []}});
const settle = async () => {for (let i = 0; i < 20; i++) await new Promise(resolve => setTimeout(resolve, 0));};

test('the server application owns the clear of the calibration, with and without a pipeline', async () => {
    const {store} = await import('@/store');
    const {serverStateReceived, serverDisconnected} = await import('@/store/slices/connection/connection-slice');
    const {loadMostRecentCalibration, setCalibrationCleared} = await import('@/store/slices/calibration/calibration-thunks');
    const {applyRealtimePipeline} = await import('@/store/slices/realtime/realtime-thunks');
    const original = globalThis.fetch;
    let mostRecent = 'A.toml', mostRecentReads = 0;
    let serverConfig: RealtimePipelineConfig | null = null;
    const applies: RealtimeAggregatorNodeConfig[] = [];
    const clears: boolean[] = [];
    globalThis.fetch = async (input, init) => {
        const url = String(input);
        if (url.includes('/calibration/most-recent')) {
            mostRecentReads++;
            return new Response(JSON.stringify(calibration(mostRecent)), {status: 200});
        }
        if (url.includes('/realtime/calibration-clear')) {
            const {cleared} = JSON.parse(String(init?.body)) as {cleared: boolean};
            clears.push(cleared);
            return new Response(JSON.stringify({cleared}), {status: 200});
        }
        if (url.includes('/realtime/config')) return new Response(JSON.stringify(serverConfig), {status: 200});
        if (url.includes('/realtime/apply')) {
            serverConfig = JSON.parse(String(init?.body)).realtimeConfig as RealtimePipelineConfig;
            applies.push(serverConfig.aggregator_config);
            return new Response(JSON.stringify({pipeline_id: 'p', camera_group_id: 'g', resolved_config: serverConfig}),
                {status: 200});
        }
        throw new Error('Unexpected request ' + url);
    };
    const serverState = (calibration_cleared: boolean, running = false) => store.dispatch(serverStateReceived(
        {server_pid: 1, state: {camera_groups: {}, calibration_cleared, realtime_pipelines: running
            ? [{id: 'p', camera_group_id: 'g', camera_ids: [], alive: true}] : []}} as never));
    const shown = () => store.getState().calibration.loadedCalibration?.path ?? null;
    try {
        // Cameras stream, real-time processing is off.
        serverState(false);
        await store.dispatch(loadMostRecentCalibration());
        await settle();
        assert.equal(shown(), 'A.toml');
        assert.deepEqual([applies.length, clears.length], [0, 0]);

        // The control sends the explicit clear; the view follows the server's answer and its app_state.
        const readsBeforeClear = mostRecentReads;
        await store.dispatch(setCalibrationCleared(true));
        await settle();
        assert.deepEqual(clears, [true]);
        assert.equal(shown(), null);
        serverState(true);
        await settle();
        assert.equal(shown(), null);

        // A start of real-time processing keeps the clear: no calibration is read or sent.
        await store.dispatch(applyRealtimePipeline(store.getState().realtime.pipelineConfig));
        serverState(true, true);
        await settle();
        assert.equal(applies.at(-1)?.calibration_toml_path, null);
        assert.equal(mostRecentReads, readsBeforeClear);
        assert.equal(shown(), null);

        // The server ends the clear after a new calibration; the view shows that calibration and sends nothing.
        mostRecent = 'B.toml';
        const appliesBefore = applies.length;
        serverState(false, true);
        await settle();
        assert.equal(shown(), 'B.toml');
        assert.deepEqual([applies.length, clears], [appliesBefore, [true]]);

        // A calibration that the user loads ends a clear.
        await store.dispatch(setCalibrationCleared(true));
        serverState(true, true);
        await store.dispatch(loadMostRecentCalibration());
        await settle();
        assert.deepEqual(clears, [true, true, false]);
        assert.equal(shown(), 'B.toml');

        // A server restart has no clear: the view shows the most recent calibration again, with no page refresh.
        await store.dispatch(setCalibrationCleared(true));
        serverState(true);
        await settle();
        assert.equal(shown(), null);
        store.dispatch(serverDisconnected());
        serverConfig = null;
        serverState(false);
        await settle();
        assert.equal(shown(), 'B.toml');
    } finally {globalThis.fetch = original;}
});
