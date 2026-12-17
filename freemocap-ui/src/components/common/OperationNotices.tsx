import type {CpuFallback} from '@freemocap/client';
import {useAppSelector} from '@/store';
import {CAMERAS_CHANGED_TEXT, realtimeIndication} from '@/services/server/realtime-progress';

/** The notice of a run whose Auto choice could not start its GPU provider and that runs on the CPU. */
export function cpuFallbackText(fallback: CpuFallback): string {
    const run = fallback.mode === 'posthoc' ? 'Post-hoc processing' : 'Real-time processing';
    return `${fallback.label} could not start on this system. ${run} uses the CPU provider.`;
}

/**
 * Neutral lines for an end that is not an error. Each line comes from the current server state only, so it goes when
 * the server state changes and needs no dismiss. A failure shows in `OperationErrorBanner`.
 */
export function OperationNotices() {
    const stopped = useAppSelector(state =>
        realtimeIndication(state.pipelines.realtimeTasks, state.connection.realtimePipelines) === 'stopped');
    const fallbacks = useAppSelector(state => state.connection.cpuFallbacks);
    if (!stopped && fallbacks.length === 0) return null;
    return <>
        {stopped && <div role="status" className="callout bg-middark">{CAMERAS_CHANGED_TEXT}</div>}
        {fallbacks.map(fallback => <div key={fallback.pipeline_id} role="status" className="callout bg-middark">
            {cpuFallbackText(fallback)}</div>)}
    </>;
}
