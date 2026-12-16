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

export type RestartPlan = {kind: 'none'} | {kind: 'stop'} | {kind: 'start'; cameraIds: string[]; closeFirst: boolean};
const NONE: RestartPlan = {kind: 'none'};

/**
 * What real-time processing must do after a change of its camera set (ADR-XXXX). The set is each camera that the user
 * ticked and keeps in the realtime set, that streams, and that is not benched for flapping. While processing runs with
 * another set, or a camera change stopped it, it restarts with the set. When the user took the last camera out, it
 * stops. When it is off or failed, nothing starts. It waits while a request runs, a start runs, the camera change of
 * @skellycam/cameras runs, a camera of the set opens, or a recording runs: a restart during a take breaks the realtime
 * files of the take.
 */
export function realtimeRestartPlan(state: RootState, benched: ReadonlySet<string> = new Set()): RestartPlan {
    const {cameras: camerasState, realtime, connection} = state;
    const indication = realtimeIndication(state.pipelines.realtimeTasks, connection.realtimePipelines);
    if (!connection.isConnected || realtime.isLoading || realtime.applyPending || indication === 'starting'
        || indication === 'failed' || state.recording.isRecording) return NONE;
    const alive = connection.realtimePipelines.find(pipeline => pipeline.alive);
    if (!alive && indication !== 'stopped') return NONE;
    const chosen = selectRealtimeCameraIds(state);
    // An empty list is no choice of the user: the cameras are not detected yet.
    if (chosen.length === 0) return camerasState.cameras.length ? {kind: 'stop'} : NONE;
    const cameras = camerasState.cameras.filter(camera => chosen.includes(camera.id));
    const opening = cameras.some(camera => camera.inGroup && camera.connectionStatus === 'available');
    if (opening || camerasState.loadingIds.length || camerasState.applyingIds.length || camerasState.selectionPending.length
        || camerasState.selectionSending.length || camerasState.selectionWaitsForState) return NONE;
    const cameraIds = cameras.filter(camera => camera.connectionStatus === 'connected' && !benched.has(camera.id))
        .map(camera => camera.id).sort();
    // With no camera left, processing stays as the server reports it, with its notice, until a camera streams again.
    if (cameraIds.length === 0) return NONE;
    if (alive && [...alive.camera_ids].sort().join() === cameraIds.join()) return NONE;
    return {kind: 'start', cameraIds, closeFirst: !!alive};
}

/** The cameras that a running or camera-stopped pipeline used and that stopped streaming, while the user kept them. */
function lostCameras(previous: RootState, current: RootState): string[] {
    const used = new Set(current.connection.realtimePipelines.flatMap(pipeline => pipeline.camera_ids));
    const chosen = selectRealtimeCameraIds(current);
    const streams = (state: RootState, id: string) =>
        state.cameras.cameras.find(camera => camera.id === id)?.connectionStatus === 'connected';
    return [...used].filter(id => chosen.includes(id) && streams(previous, id) && !streams(current, id));
}

export const realtimeRestartListenerMiddleware = createListenerMiddleware();
const startListening = realtimeRestartListenerMiddleware.startListening.withTypes<RootState>();

// The flap guard: the time of the last loss of each camera, and the cameras that are lost two times in the window.
const lastLoss = new Map<string, number>();
// The close and the start of one restart run as one step: the states between them do not start another restart.
let restarting = false;
const benched = new Set<string>();

startListening({
    predicate: (_action, current, previous) => previous.cameras !== current.cameras
        || previous.realtimeCameras !== current.realtimeCameras
        || previous.connection.realtimePipelines !== current.connection.realtimePipelines,
    effect: (_action, api) => {
        const current = api.getState(), previous = api.getOriginalState();
        // Processing is off, and no restart or request runs: the guard starts again.
        if (realtimeIndication(current.pipelines.realtimeTasks, current.connection.realtimePipelines) === 'off'
            && !restarting && !current.realtime.isLoading && !current.realtime.applyPending) {
            lastLoss.clear();
            benched.clear();
            return;
        }
        // A change by the user of a camera, a tick or its realtime switch, takes it out of the guard.
        for (const camera of current.cameras.cameras) {
            const before = previous.cameras.cameras.find(item => item.id === camera.id);
            if (before && (before.selected !== camera.selected
                || previous.realtimeCameras.enabled[camera.id] !== current.realtimeCameras.enabled[camera.id])) {
                lastLoss.delete(camera.id);
                benched.delete(camera.id);
            }
        }
        const now = Date.now();
        for (const id of lostCameras(previous, current)) {
            const last = lastLoss.get(id);
            if (last !== undefined && now - last < FLAP_WINDOW_MS) benched.add(id);
            lastLoss.set(id, now);
        }
    },
});

const planKey = (state: RootState) => JSON.stringify(realtimeRestartPlan(state, benched));
const relevant = (previous: RootState, current: RootState) => previous.cameras !== current.cameras
    || previous.realtimeCameras !== current.realtimeCameras || previous.connection !== current.connection
    || previous.realtime !== current.realtime || previous.pipelines.realtimeTasks !== current.pipelines.realtimeTasks
    || previous.recording.isRecording !== current.recording.isRecording;
let stoppedByUser = false;
// A plan whose close the server refused is not tried again until the plan changes: no request loop.
let refusedPlan: string | null = null;

startListening({
    predicate: (action, current, previous) => realtimeUserStopped.match(action)
        || !restarting && relevant(previous, current) && realtimeRestartPlan(current, benched).kind !== 'none'
        && planKey(current) !== planKey(previous) && planKey(current) !== refusedPlan,
    effect: async (action, api) => {
        // The newest change wins; a stop by the user ends each restart that waits or runs.
        api.cancelActiveListeners();
        if (realtimeUserStopped.match(action)) {
            stoppedByUser = true;
            lastLoss.clear();
            benched.clear();
            return;
        }
        await api.delay(RESTART_SETTLE_MS);
        const plan = realtimeRestartPlan(api.getState(), benched);
        if (plan.kind === 'none') return;
        restarting = true;
        stoppedByUser = false;
        try {
            if (plan.kind === 'stop' || plan.closeFirst) {
                const key = planKey(api.getState());
                const closed = await api.dispatch(closePipeline());
                refusedPlan = closePipeline.rejected.match(closed) ? key : null;
                if (plan.kind === 'stop' || refusedPlan) return;
            }
            if (stoppedByUser) return;
            api.dispatch(applyRealtimePipeline({...api.getState().realtime.pipelineConfig, cameraIds: plan.cameraIds}));
        } finally {
            restarting = false;
        }
    },
});
