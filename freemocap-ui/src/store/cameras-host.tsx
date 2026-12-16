import type {CamerasHost, CamerasLive} from '@skellycam/cameras';
import {serverClient} from '@/services/server/sdk';
import {useServer} from '@/services/server/server-context';
import {CameraTileText} from '@/components/camera-tiles/CameraTileText';
import {selectIsAnyRecording} from '@/store/slices/recording/recording-slice';
import {CAMERA_SETTINGS_KEY} from '@/store/slices/realtime-cameras/realtime-cameras-slice';
import type {RootState} from './root-state-types';

const JSON_HEADERS = {'Content-Type': 'application/json'} as const;
// FreeMoCap has no recording guard: the camera buttons are disabled during a recording
const NO_GUARD = {requestGuardedAction: (_label: string, action: () => void) => action()};

/** What FreeMoCap gives @skellycam/cameras (its specs/shared-packages.md 7). Import it only through the store, as the
 * thunks and the listeners get it as the extra argument of the store. */
export const camerasHost: CamerasHost = {
    server: {
        // the package query holds the same request: new_only, or else user_act
        detect: (_query, request) => serverClient().responses.cameras_detect_endpoint_skellycam_camera_detect_post({query: {
            filter_virtual: request.filterVirtual ?? true,
            ...(request.newOnly ? {new_only: true} : request.userAct ? {user_act: true} : {}),
        }}),
        apply: (body, signal) => serverClient().responses.camera_group_apply_post_endpoint_skellycam_camera_group_apply_post(
            {headers: JSON_HEADERS, body: body as never, signal}),
        searchExposure: cameraIds => serverClient().responses.camera_group_exposure_auto_skellycam_camera_group_exposure_auto_post(
            {headers: JSON_HEADERS, body: cameraIds ? {camera_ids: cameraIds} : null}),
        closeAll: () => serverClient().responses.close_all_camera_groups_skellycam_camera_group_close_all_delete(),
    },
    live: (root: RootState) => ({
        // shortcut: the same type gap as the matcher of the app_state (store.ts)
        cameraGroups: root.connection.cameraGroups as unknown as CamerasLive['cameraGroups'], isRecording: selectIsAnyRecording(root), serverPid: root.connection.serverPid,
    }),
    usePreview: () => {
        const {setTile, getTileTimings, connectedCameraIds, gridCameraIds, isConnected} = useServer();
        return {setTile, tileTimings: getTileTimings, connectedCameraIds, gridCameraIds, isConnected};
    },
    useGuard: () => NO_GUARD,
    storageKeys: {settings: CAMERA_SETTINGS_KEY, filterVirtual: 'freemocap:cameras.filterVirtualCameras'},
    bottomLeft: cameraId => <CameraTileText cameraId={cameraId}/>,
    // waits for: the `rowEnd` slot of the package; then `rowEnd: cameraId => <RealtimeCameraSwitch cameraId={cameraId}/>`
};
