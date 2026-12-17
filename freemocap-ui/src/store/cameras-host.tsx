import type {CamerasGroup, CamerasHost} from '@skellycam/cameras';
import {serverClient} from '@/services/server/sdk';
import {useServer} from '@/services/server/server-context';
import {CameraTileText} from '@/components/camera-tiles/CameraTileText';
import {RealtimeCameraSwitch} from '@/components/camera-tiles/RealtimeCameraSwitch';
import {selectCameraCheckRunning} from '@/store/slices/connection/connection-selectors';
import {selectIsAnyRecording} from '@/store/slices/recording/recording-slice';
import {CAMERA_SETTINGS_KEY} from '@/store/slices/realtime-cameras/realtime-cameras-slice';
import type {RootState} from './root-state-types';
import type {CameraGroupSnapshot} from './slices/connection/connection-types';

const JSON_HEADERS = {'Content-Type': 'application/json'} as const;
// FreeMoCap has no recording guard: the camera buttons are disabled during a recording
const NO_GUARD = {requestGuardedAction: (_label: string, action: () => void) => action()};
// A correct apply of skellycam can wait for a detection that runs, the start of each camera process, then up to 30 s for
// the open answers and 30 s for the warm-up (PARENT_WAIT_LIMIT_S of camera_group.py). This limit only ends the wait on a
// server that never answers, so that the camera list does not stay in "connecting" for ever.
export const APPLY_LIMIT_S = 120;
export const APPLY_LIMIT_TEXT = `The cameras gave no answer in ${APPLY_LIMIT_S} s. Close the cameras, then connect them again.`;

/** What FreeMoCap gives @skellycam/cameras (its specs/shared-packages.md 7). Import it only through the store, as the
 * thunks and the listeners get it as the extra argument of the store. */
export const camerasHost: CamerasHost = {
    server: {
        // the package query holds the same request: the filter of the user, and new_only or else user_act
        detect: (_query, request) => serverClient().responses.cameras_detect_endpoint_skellycam_camera_detect_post({query: {
            filter_virtual: request.filterVirtual,
            ...(request.newOnly ? {new_only: true} : request.userAct ? {user_act: true} : {}),
        }}),
        apply: async (body, signal) => {
            const limit = AbortSignal.timeout(APPLY_LIMIT_S * 1000);
            try {
                return await serverClient().responses.camera_group_apply_post_endpoint_skellycam_camera_group_apply_post(
                    {headers: JSON_HEADERS, body: body as never, signal: signal ? AbortSignal.any([signal, limit]) : limit});
            } catch (error) {
                throw limit.aborted ? new Error(APPLY_LIMIT_TEXT) : error;
            }
        },
        searchExposure: cameraIds => serverClient().responses.camera_group_exposure_auto_skellycam_camera_group_exposure_auto_post(
            {headers: JSON_HEADERS, body: cameraIds ? {camera_ids: cameraIds} : null}),
        closeAll: () => serverClient().responses.close_all_camera_groups_skellycam_camera_group_close_all_delete(),
    },
    live: (root: RootState) => ({
        cameraGroups: root.connection.cameraGroups, isRecording: selectIsAnyRecording(root), serverPid: root.connection.serverPid,
        detectBlocked: selectCameraCheckRunning(root),
    }),
    usePreview: () => {
        const {setTile, getTileTimings, connectedCameraIds, gridCameraIds, isConnected} = useServer();
        return {setTile, tileTimings: getTileTimings, connectedCameraIds, gridCameraIds, isConnected};
    },
    useGuard: () => NO_GUARD,
    storageKeys: {settings: CAMERA_SETTINGS_KEY, filterVirtual: 'freemocap:cameras.filterVirtualCameras'},
    bottomLeft: cameraId => <CameraTileText cameraId={cameraId}/>,
    beforeSettings: cameraId => <RealtimeCameraSwitch cameraId={cameraId}/>,
};

// The client refuses an app_state with a camera value that message-contract.ts does not list, and then the UI stops
// updating. This line stops the type check when skellycam has a value or an empty field that the contract does not take.
// `Plain` writes an interface as an object type, which the open objects of the contract take.
type Plain<T> = T extends object ? {[K in keyof T]: Plain<T[K]>} : T;
({}) as Plain<CamerasGroup> satisfies Pick<CameraGroupSnapshot, 'configs' | 'cameras'>;
