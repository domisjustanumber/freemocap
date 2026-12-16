import {createAction, createListenerMiddleware} from '@reduxjs/toolkit';
import type {RootState} from './root-state-types';
import {applyRealtimePipeline, closePipeline} from './slices/realtime/realtime-thunks';
import {selectRealtimeCameraIds} from './slices/realtime-cameras/realtime-cameras-slice';
import {realtimeIndication} from '@/services/server/realtime-progress';

/** A stop by the user of real-time processing. It cancels a restart of this listener (a manual stop wins). */
export const realtimeUserStopped = createAction('realtime/userStopped');

/** Quick changes in a row end in one restart with the last set. */
export const RESTART_SETTLE_MS = 500;
/** A camera that is lost two times in this time is not taken back until the user changes it or starts again. */
export const FLAP_WINDOW_MS = 60_000;

/** wait: a restart can be due, but not now. none: nothing is due (off, failed, or the alive set fits). */
export type RestartPlan = {kind: 'none'} | {kind: 'wait'} | {kind: 'stop'}
    | {kind: 'start'; cameraIds: string[]; closeFirst: boolean};
const NONE: RestartPlan = {kind: 'none'};
const WAIT: RestartPlan = {kind: 'wait'};

/**
 * What real-time processing must do for the camera set of this client (ADR-YPC3). The set is each camera that the user
 * ticked and keeps in the realtime set, that streams, and that is not benched for flapping. While processing runs with
 * another set, or a camera change stopped it, it restarts with the set. When the user took the last camera out, it
 * stops. When it is off or failed, nothing starts. It waits while a request runs, a start runs, the camera change of
 * @skellycam/cameras runs, a camera of the set opens, no camera of the set streams, or a recording runs: a restart
 * during a take breaks the realtime files of the take. Only a change of the camera facts of this client makes the
 * plan act (the listener below), never a changed pipeline alone.
 */
export function realtimeRestartPlan(state: RootState, benched: ReadonlySet<string> = new Set()): RestartPlan {
    const {cameras: camerasState, realtime, connection} = state;
    const indication = realtimeIndication(state.pipelines.realtimeTasks, connection.realtimePipelines);
    if (indication === 'off' || indication === 'failed') return NONE;
    if (!connection.isConnected || realtime.isLoading || realtime.applyPending || indication === 'starting'
        || state.recording.isRecording) return WAIT;
    const alive = connection.realtimePipelines.find(pipeline => pipeline.alive);
    const chosen = selectRealtimeCameraIds(state);
    // An empty list is no choice of the user: the cameras are not detected yet.
    if (chosen.length === 0) return camerasState.cameras.length ? {kind: 'stop'} : WAIT;
    const cameras = camerasState.cameras.filter(camera => chosen.includes(camera.id));
    const opening = cameras.some(camera => camera.inGroup && camera.connectionStatus === 'available');
    if (opening || camerasState.loadingIds.length || camerasState.applyingIds.length || camerasState.selectionPending.length
        || camerasState.selectionSending.length || camerasState.selectionWaitsForState) return WAIT;
    const cameraIds = cameras.filter(camera => camera.connectionStatus === 'connected' && !benched.has(camera.id))
        .map(camera => camera.id).sort();
    // With no camera left, processing stays as the server reports it, with its notice, until a camera streams again.
    if (cameraIds.length === 0) return WAIT;
    if (alive && [...alive.camera_ids].sort().join() === cameraIds.join()) return NONE;
    return {kind: 'start', cameraIds, closeFirst: !!alive};
}

const streams = (state: RootState, id: string) =>
    state.cameras.cameras.find(camera => camera.id === id)?.connectionStatus === 'connected';

/** The cameras of this client whose facts changed: a tick, a realtime switch, or a camera of the set that stopped or
 * started streaming. A changed pipeline is not a fact of this client. */
function changedCameras(previous: RootState, current: RootState): string[] {
    const chosen = new Set([...selectRealtimeCameraIds(previous), ...selectRealtimeCameraIds(current)]);
    return current.cameras.cameras.filter(camera => {
        const before = previous.cameras.cameras.find(item => item.id === camera.id);
        return before && (before.selected !== camera.selected
            || previous.realtimeCameras.enabled[camera.id] !== current.realtimeCameras.enabled[camera.id]
            // in the group before and after: the first state after a connect is no loss and no return
            || chosen.has(camera.id) && !!before.inGroup && !!camera.inGroup
                && streams(previous, camera.id) !== streams(current, camera.id));
    }).map(camera => camera.id);
}

/** The cameras that a running or camera-stopped pipeline used and that stopped streaming, while the user kept them. */
function lostCameras(previous: RootState, current: RootState): string[] {
    const used = new Set(current.connection.realtimePipelines.flatMap(pipeline => pipeline.camera_ids));
    const chosen = selectRealtimeCameraIds(current);
    return [...used].filter(id => chosen.includes(id) && streams(previous, id) && !streams(current, id));
}

export const realtimeRestartListenerMiddleware = createListenerMiddleware();
const startListening = realtimeRestartListenerMiddleware.startListening.withTypes<RootState>();

// A change of the camera facts of this client that the plan did not act on yet. It waits through a `wait` plan.
let pending = false;
// The flap guard: the time of the last loss of each camera, and the cameras that are lost two times in the window.
const lastLoss = new Map<string, number>();
const benched = new Set<string>();
// The close and the start of one restart run as one step: the states between them do not start another restart.
let restarting = false;
let stoppedByUser = false;
// A plan whose close the server refused is not tried again until the plan changes: no request loop.
let refusedPlan: string | null = null;

const planKey = (state: RootState) => JSON.stringify(realtimeRestartPlan(state, benched));
const relevant = (previous: RootState, current: RootState) => previous.cameras !== current.cameras
    || previous.realtimeCameras !== current.realtimeCameras || previous.connection !== current.connection
    || previous.realtime !== current.realtime || previous.pipelines.realtimeTasks !== current.pipelines.realtimeTasks
    || previous.recording.isRecording !== current.recording.isRecording;

startListening({
    predicate: (action, current, previous) => realtimeUserStopped.match(action) || relevant(previous, current),
    effect: async (action, api) => {
        if (realtimeUserStopped.match(action)) {
            api.cancelActiveListeners();
            stoppedByUser = true;
            pending = false;
            lastLoss.clear();
            benched.clear();
            return;
        }
        const current = api.getState(), previous = api.getOriginalState();
        const off = realtimeIndication(current.pipelines.realtimeTasks, current.connection.realtimePipelines) === 'off';
        if (off && !restarting && !current.realtime.isLoading && !current.realtime.applyPending) {
            lastLoss.clear();
            benched.clear();
        }
        const changed = changedCameras(previous, current);
        // A tick or a realtime switch of the user takes the camera out of the flap guard.
        for (const id of changed) {
            const camera = current.cameras.cameras.find(item => item.id === id)!;
            const before = previous.cameras.cameras.find(item => item.id === id)!;
            if (before.selected !== camera.selected
                || previous.realtimeCameras.enabled[id] !== current.realtimeCameras.enabled[id]) {
                lastLoss.delete(id);
                benched.delete(id);
            }
        }
        const now = Date.now();
        for (const id of lostCameras(previous, current)) {
            const last = lastLoss.get(id);
            if (last !== undefined && now - last < FLAP_WINDOW_MS) benched.add(id);
            lastLoss.set(id, now);
        }
        if (changed.length) pending = true;
        const plan = realtimeRestartPlan(current, benched);
        if (plan.kind === 'none') pending = false;  // off, failed, or the alive set already fits
        if (!pending || restarting || plan.kind === 'wait' || planKey(current) === refusedPlan
            || !changed.length && planKey(current) === planKey(previous)) return;

        // The newest change wins; a stop by the user ends each restart that waits or runs.
        api.cancelActiveListeners();
        await api.delay(RESTART_SETTLE_MS);
        const next = realtimeRestartPlan(api.getState(), benched);
        if (next.kind === 'none') pending = false;
        if (!pending || (next.kind !== 'start' && next.kind !== 'stop')) return;
        pending = false;
        restarting = true;
        stoppedByUser = false;
        try {
            if (next.kind === 'stop' || next.closeFirst) {
                const key = planKey(api.getState());
                const closed = await api.dispatch(closePipeline());
                refusedPlan = closePipeline.rejected.match(closed) ? key : null;
                if (next.kind === 'stop' || refusedPlan) return;
            }
            if (stoppedByUser) return;
            api.dispatch(applyRealtimePipeline({...api.getState().realtime.pipelineConfig, cameraIds: next.cameraIds}));
        } finally {
            restarting = false;
        }
    },
});
