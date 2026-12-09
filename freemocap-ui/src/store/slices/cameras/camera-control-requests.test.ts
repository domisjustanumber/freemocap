// The camera rows follow the UI of skellycam (ADR-R5WP):
// - A failure or a warning of a camera shows in the row of that camera in the camera list, not in the error banner.
//   The source is the `status` of the camera in the state of the server (`state`, `failure`, `warnings`); the message
//   goes when the state changes. The answer of an apply request sets the failure until the next state arrives.
// - A camera with the state `failed` or `dead` reads "Failed: <stage>: <reason>" in the warning colour, with a retry
//   line that names the button of freemocap ("Connect Cameras" or "Update Settings").
// - The warning kinds `add_light` and `exposure_search_failed` show as a chip, with the text of the server as the
//   tooltip. Each other kind shows the text of the server as a line. The UI shows the texts of the server as they
//   come, in English. The fixed sentences are in `src/i18n/locales/en-english.json` only.
// - Each apply request names each camera of the open group that is not ticked with `use_this_camera: false`. A tick or
//   an untick while a group is open sends the request when the auto-apply switch is on. The check box is disabled
//   during a recording. Only an action of the user (Connect Cameras, Update Settings) sends `retry_camera_ids` for the
//   ticked cameras that failed; an automatic request sends none.
// - A camera that skellycam marks `virtual` is never ticked. Its check box is disabled, its row is grey with a
//   "virtual" chip, and its settings do not open.
// - The UI shows the stop text of a realtime pipeline in the banner and the status line of realtime processing; the
//   label of the control does not change.
// The realtime inclusion of a camera follows its tick (ADR-XAK5):
// - The inclusion is `isRealtimeIncluded`: `selected` and `realtimeEnabled`. The icon of the camera row shows it, and
//   `realtimeCameraIds` of `applyRealtimePipeline` names only the cameras that it includes.
// - `realtimeEnabled` is the choice of the user, kept through an untick. An untick shows the icon off and removes the
//   camera from the request. A tick shows the kept choice again: on by default, off when the user turned it off.
// - `cameraRealtimeToggled` changes only a ticked camera; the icon of a camera that is not ticked cannot be clicked.
//   The icon of a virtual camera is always off. A recording disables each check box for a time only. A failed camera
//   can be ticked.
// - Saved settings with `realtimeEnabled` on for a camera that is not ticked load with the icon off and the camera out
//   of the request.
import assert from 'node:assert/strict';
import {store} from '../../index';
import type {CameraStatus, Certification} from '@freemocap/client';
import {camerasConnectOrUpdate, detectCameras} from './cameras-thunks';
import {createDefaultCameraConfig} from './cameras-types';
import {cameraRealtimeToggled, cameraSelectionToggled} from './cameras-slice';
import {isRealtimeIncluded, selectRealtimeEnabledCameraConfigs} from './cameras-selectors';
import {pipelineErrorCleared} from '../realtime/realtime-slice';
import {stopRecording} from '../recording/recording-thunks';
import {serverStateReceived} from '../connection/connection-slice';

async function checkControls() {
    const original = globalThis.fetch;
    const calls: string[] = [];
    try {
        globalThis.fetch = async (input, init) => {
            const path = new URL(String(input)).pathname;
            calls.push(`${init?.method} ${path}`);
            return new Response('[]');
        };
        assert.equal(await store.dispatch(stopRecording()).unwrap(), null);
        assert.deepEqual(calls, ['POST /skellycam/camera/group/all/record/stop']);
        console.log('Camera control requests passed');
    } finally {
        globalThis.fetch = original;
    }
}
/** A refusal for the required start check shows until the server's state no longer requires it; other errors stay. */
async function checkStartCheckRefusal() {
    const original = globalThis.fetch;
    const certification = (start_required: boolean) =>
        ({host: {name: 'h', os: 'o'}, items: [], gpu_held_by: [], pending_reports: [], start_required}) as Certification;
    const snapshot = (start_required: boolean) => serverStateReceived({server_pid: 1, state: {camera_groups: {},
        realtime_pipelines: [], certification: certification(start_required)}});
    const sentence = 'FreeMoCap must finish its system checks before cameras can start.';
    let answer = () => new Response(JSON.stringify({detail: {code: 'start-check-required', message: sentence}}), {status: 409});
    try {
        globalThis.fetch = async () => answer();
        store.dispatch(serverStateReceived({server_pid: 1, state: {camera_groups: {group: {id: 'group',
            configs: {'camera-A': createDefaultCameraConfig('camera-A', 0, 'Camera')}, cameras: {}, alive: true,
            recording_in_progress: false}}, realtime_pipelines: []}}));
        store.dispatch(snapshot(true));
        await store.dispatch(camerasConnectOrUpdate());
        assert.equal(store.getState().cameras.error, sentence);
        store.dispatch(snapshot(true));
        assert.equal(store.getState().cameras.error, sentence, 'the refusal shows while the check is still required');
        store.dispatch(snapshot(false));
        assert.equal(store.getState().cameras.error, null, 'the refusal goes once the server no longer requires the check');
        answer = () => new Response(JSON.stringify({detail: 'Camera busy'}), {status: 500});
        await store.dispatch(camerasConnectOrUpdate());
        store.dispatch(snapshot(false));
        assert.equal(store.getState().cameras.error, 'Camera busy', 'any other error stays until dismissed or a new request');
        console.log('Start-check camera refusal reconciliation passed');
    } finally {
        globalThis.fetch = original;
    }
}
Object.defineProperty(globalThis, 'localStorage', {value: {
    getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {}, key: () => null, length: 0,
}});
const configOf = (id: string, index: number) => createDefaultCameraConfig(id, index, `Camera ${id}`);
const groupState = (statuses: Record<string, CameraStatus>) => serverStateReceived({server_pid: 1, state: {camera_groups: {group: {
    id: 'group', configs: {A: configOf('A', 0), B: configOf('B', 1), C: configOf('C', 2)},
    cameras: Object.fromEntries(Object.entries(statuses).map(([id, status]) => [id, {status}])),
    alive: true, recording_in_progress: false}}, realtime_pipelines: []}});
const failedA: Record<string, CameraStatus> = {A: {state: 'failed', failure: {stage: 'open', reason: 'device busy', code: 'busy'}},
    B: {state: 'ready', warnings: [{kind: 'add_light', camera_ids: ['B'], text: 'Camera B: add light'}]}, C: {state: 'ready'}};
const camera = (id: string) => store.getState().cameras.cameras.find(item => item.id === id)!;

/** The row shows the server's current status: a failed camera reads its failure, and it clears by itself. */
function checkServerStatus() {
    store.dispatch(groupState(failedA));
    assert.equal(camera('A').connectionStatus, 'error');
    assert.equal(camera('A').failure, 'open: device busy');
    assert.equal(camera('B').connectionStatus, 'connected');
    store.dispatch(groupState({A: {state: 'ready'}}));
    assert.equal(camera('A').connectionStatus, 'connected');
    assert.equal(camera('A').failure, undefined, 'a new state without the failure clears it');
    console.log('Camera server status passed');
}

/** An untick closes the camera at once with use_this_camera false; only a user's update retries a failed camera. */
async function checkCloseAndRetry() {
    const original = globalThis.fetch;
    const bodies: {camera_configs: Record<string, {use_this_camera: boolean}>; retry_camera_ids: string[]}[] = [];
    try {
        globalThis.fetch = async (_input, init) => {
            bodies.push(JSON.parse(String(init?.body)));
            return new Response(JSON.stringify({group_id: 'group', camera_configs: {A: configOf('A', 0), B: configOf('B', 1)},
                camera_failures: {A: {stage: 'open', reason: 'still busy'}}}));
        };
        store.dispatch(groupState(failedA));
        store.dispatch(cameraSelectionToggled('C'));
        await new Promise(resolve => setTimeout(resolve, 450));
        assert.equal(bodies.length, 1, 'a tick while the group is open sends at once');
        const use = (index: number) => Object.fromEntries(Object.entries(bodies[index].camera_configs)
            .filter(([id]) => ['A', 'B', 'C'].includes(id)).map(([id, config]) => [id, config.use_this_camera]));
        assert.deepEqual(use(0), {A: true, B: true, C: false});
        assert.deepEqual(bodies[0].retry_camera_ids, [], 'a tick never retries a failed camera');
        await store.dispatch(camerasConnectOrUpdate());
        assert.deepEqual(use(1), {A: true, B: true, C: false}, 'the unticked camera of the open group stays named');
        assert.deepEqual(bodies[1].retry_camera_ids, ['A'], 'a user update retries the ticked failed camera');
        assert.equal(camera('A').failure, 'open: still busy', 'the failure of the answer shows until the next state');
        console.log('Camera close and retry requests passed');
    } finally {
        globalThis.fetch = original;
    }
}

/** The server's reason for a stopped pipeline shows once, stays dismissed, and goes when the server drops it. */
function checkRealtimeStopReason() {
    const pipelines = (list: object[]) => serverStateReceived({server_pid: 1, state: {camera_groups: {},
        realtime_pipelines: list as never}});
    const stopped = pipelines([{id: 'p', camera_group_id: 'group', camera_ids: ['A'], alive: false, error: 'a camera closed'}]);
    store.dispatch(stopped);
    assert.equal(store.getState().realtime.error, 'a camera closed');
    store.dispatch(pipelineErrorCleared());
    store.dispatch(stopped);
    assert.equal(store.getState().realtime.error, null, 'a dismissed reason does not come back with the same state');
    store.dispatch(stopped);
    store.dispatch(pipelines([]));
    assert.equal(store.getState().realtime.stopReason, null);
    store.dispatch(stopped);
    assert.equal(store.getState().realtime.error, 'a camera closed', 'a new stop shows again');
    store.dispatch(pipelines([]));
    assert.equal(store.getState().realtime.error, null, 'the reason goes when the server no longer holds the pipeline');
    console.log('Realtime stop reason passed');
}

/** A virtual camera is listed but never ticked, and a tick does not select it. */
async function checkVirtualCamera() {
    const original = globalThis.fetch;
    try {
        globalThis.fetch = async () => new Response(JSON.stringify({cameras: [
            {camera_id: 'V', index: 3, name: 'Virtual Camera', virtual: true}]}));
        await store.dispatch(detectCameras());
        assert.equal(camera('V').selected, false);
        assert.equal(camera('V').deviceInfo.virtual, true);
        store.dispatch(cameraSelectionToggled('V'));
        assert.equal(camera('V').selected, false);
        console.log('Virtual camera selection passed');
    } finally {
        globalThis.fetch = original;
    }
}
/** A detect that a click started sends user_act=true; the automatic detect sends no user_act (R5WP, skellycam 31CX 1). */
async function checkDetectUserAct() {
    const original = globalThis.fetch;
    const urls: string[] = [];
    try {
        globalThis.fetch = async (input) => {
            urls.push(String(input));
            return new Response(JSON.stringify({cameras: []}));
        };
        await store.dispatch(detectCameras({filterVirtual: true}));
        await store.dispatch(detectCameras());
        await store.dispatch(detectCameras({filterVirtual: true, userAct: true}));
        assert.ok(!urls[0].includes('user_act'), 'an automatic detect sends no user_act');
        assert.ok(!urls[1].includes('user_act'), 'a default detect sends no user_act');
        assert.equal(new URL(urls[2]).searchParams.get('user_act'), 'true', 'a click-started detect sends user_act=true');
        console.log('Detect user_act passed');
    } finally {
        globalThis.fetch = original;
    }
}
/** A Detect refused while a check opens the cameras shows until the server's state shows no check; the next Detect is
 * sent as usual (ADR-D5NG). */
async function checkDetectRefusedDuringCheck() {
    const original = globalThis.fetch;
    const run = {level: 'quick', items: [], state: 'running', done: 0, total: 4, seconds_estimate: 30};
    const snapshot = (running: boolean) => serverStateReceived({server_pid: 1, state: {camera_groups: {},
        realtime_pipelines: [], certification: {host: {name: 'h', os: 'o'}, items: [], gpu_held_by: [], pending_reports: [],
            start_required: false, ...(running ? {run} : {})} as Certification}});
    const sentence = 'The start check is running; the detect start was refused. Start again when the check ends.';
    const calls: string[] = [];
    let answer = () => new Response(JSON.stringify({detail: {code: 'quick-check-running', message: sentence}}), {status: 409});
    try {
        globalThis.fetch = async input => { calls.push(new URL(String(input)).pathname); return answer(); };
        store.dispatch(snapshot(true));
        await store.dispatch(detectCameras({filterVirtual: true, userAct: true}));
        assert.equal(store.getState().cameras.error, sentence);
        assert.equal(store.getState().cameras.isLoading, false);
        store.dispatch(snapshot(true));
        assert.equal(store.getState().cameras.error, sentence, 'the refusal shows while the check runs');
        store.dispatch(snapshot(false));
        assert.equal(store.getState().cameras.error, null, 'the refusal goes once the check ended');
        answer = () => new Response(JSON.stringify({cameras: []}));
        await store.dispatch(detectCameras({filterVirtual: true, userAct: true}));
        assert.deepEqual(calls, ['/skellycam/camera/detect', '/skellycam/camera/detect'], 'the next Detect is sent');
        assert.equal(store.getState().cameras.error, null);
        console.log('Detect refused during a check passed');
    } finally {
        globalThis.fetch = original;
    }
}
/** Untick then tick keeps the camera in the realtime request, unless its own realtime switch is off. */
function checkRetickKeepsRealtime() {
    store.dispatch(groupState({A: {state: 'ready'}, B: {state: 'ready'}, C: {state: 'ready'}}));
    const ids = () => Object.keys(selectRealtimeEnabledCameraConfigs(store.getState())).filter(id => ['A', 'B', 'C'].includes(id));
    store.dispatch(cameraRealtimeToggled('B'));
    store.dispatch(cameraSelectionToggled('A'));
    store.dispatch(cameraSelectionToggled('B'));
    store.dispatch(cameraSelectionToggled('A'));
    store.dispatch(cameraSelectionToggled('B'));
    assert.deepEqual(ids().sort(), ['A', 'C'], 'a re-ticked camera is in the realtime request; a deliberate realtime off stays off');
    console.log('Re-tick realtime passed');
}
/** The icon and the request include a camera only while it is ticked; an untick keeps the choice; a camera that is not
 * ticked in saved settings from before loads not included (ADR-XAK5). */
async function checkInclusionFollowsTick() {
    store.dispatch(groupState({A: {state: 'ready'}, B: {state: 'ready'}, C: {state: 'ready'}}));
    const ids = () => Object.keys(selectRealtimeEnabledCameraConfigs(store.getState())).filter(id => ['A', 'B', 'C'].includes(id));
    store.dispatch(cameraSelectionToggled('A'));
    assert.equal(isRealtimeIncluded(camera('A')), false, 'an untick shows the inclusion off');
    assert.ok(!ids().includes('A'), 'the request never names a camera that is not ticked');
    store.dispatch(cameraRealtimeToggled('A'));
    assert.equal(camera('A').realtimeEnabled, true, 'the icon of a camera that is not ticked changes nothing');
    store.dispatch(cameraSelectionToggled('A'));
    assert.equal(isRealtimeIncluded(camera('A')), true, 'a tick shows the kept choice');
    const original = globalThis.fetch, getItem = localStorage.getItem;
    try {
        localStorage.getItem = () => JSON.stringify({D: {selected: false, realtimeEnabled: true, desiredConfig: {}, settingsVersion: 2}});
        globalThis.fetch = async () => new Response(JSON.stringify({cameras: [
            {camera_id: 'D', index: 4, name: 'Saved Camera', virtual: false}, {camera_id: 'V', index: 3, name: 'Virtual Camera', virtual: true}]}));
        await store.dispatch(detectCameras());
        assert.equal(isRealtimeIncluded(camera('D')), false, 'saved: inclusion on for a camera that is not ticked loads off');
        assert.equal(isRealtimeIncluded(camera('V')), false, 'a virtual camera is never included');
        assert.deepEqual(Object.keys(selectRealtimeEnabledCameraConfigs(store.getState())).filter(id => ['D', 'V'].includes(id)), []);
        console.log('Realtime inclusion follows the tick passed');
    } finally {
        globalThis.fetch = original;
        localStorage.getItem = getItem;
    }
}
void checkControls().then(checkStartCheckRefusal).then(checkServerStatus).then(checkCloseAndRetry)
    .then(checkRealtimeStopReason).then(checkVirtualCamera).then(checkDetectUserAct).then(checkDetectRefusedDuringCheck).then(checkRetickKeepsRealtime).then(checkInclusionFollowsTick).catch(error => {console.error(error); process.exitCode = 1;});
