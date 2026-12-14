import {useAppSelector} from '@/store';
import {selectActiveRecordingFullPath} from '@/store/slices/active-recording/active-recording-slice';
import {select3dSkippedForCalibration} from '@/store/slices/pipelines/pipelines-slice';
import {CAMERAS_CHANGED_TEXT, realtimeIndication} from '@/services/server/realtime-progress';

/**
 * Neutral lines for an end that is not an error. Each line comes from the current server state only, so it goes when
 * the server state changes and needs no dismiss. A failure shows in `OperationErrorBanner`.
 */
export function OperationNotices() {
    const stopped = useAppSelector(state =>
        realtimeIndication(state.pipelines.realtimeTasks, state.connection.realtimePipelines) === 'stopped');
    const needsCalibration = useAppSelector(select3dSkippedForCalibration(useAppSelector(selectActiveRecordingFullPath)));
    return <>
        {stopped && <div role="status" className="callout">{CAMERAS_CHANGED_TEXT}</div>}
        {needsCalibration && <div role="status" className="callout">Recorded. 3D processing needs a calibration first.</div>}
    </>;
}
