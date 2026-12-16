import {useAppSelector} from '@/store';
import {CAMERAS_CHANGED_TEXT, realtimeIndication} from '@/services/server/realtime-progress';

/**
 * Neutral lines for an end that is not an error. Each line comes from the current server state only, so it goes when
 * the server state changes and needs no dismiss. A failure shows in `OperationErrorBanner`.
 */
export function OperationNotices() {
    const stopped = useAppSelector(state =>
        realtimeIndication(state.pipelines.realtimeTasks, state.connection.realtimePipelines) === 'stopped');
    if (!stopped) return null;
    return <div role="status" className="callout bg-middark">{CAMERAS_CHANGED_TEXT}</div>;
}
