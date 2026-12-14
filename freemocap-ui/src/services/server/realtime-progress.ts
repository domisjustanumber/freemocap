import type {TaskRegistrySnapshot} from './transport/message-contract';
import type {RealtimePipelineSnapshot} from '@/store/slices/connection/connection-types';

/** Select existing registry records; their result is the operation's full snapshot. */
export function latestRealtimeTask(tasks: TaskRegistrySnapshot['tasks']) {
    return tasks.filter(task => task.task_type === 'realtime_startup')
        .reduce<TaskRegistrySnapshot['tasks'][number] | null>((latest, task) =>
            !latest || Date.parse(task.created_at) >= Date.parse(latest.created_at) ? task : latest, null);
}

/** A camera change stopped the pipeline: an observed end, not a failure (ADR-C1H1). */
export const camerasChanged = (p: RealtimePipelineSnapshot) => !p.alive && p.stop_cause === 'cameras_changed';

export const CAMERAS_CHANGED_TEXT = 'Stopped: the cameras changed';

export type RealtimeIndication = 'off' | 'starting' | 'running' | 'failed' | 'stopped';

/** The state of the "Real-time processing" control from the last task snapshot and `app_state` of the server only
 *  (ADR-M6VA). The start is complete when the server delivered the first processed frame of its pipeline. A pipeline
 *  that a camera change stopped is `stopped`, not `failed` (ADR-C1H1). */
export function realtimeIndication(tasks: TaskRegistrySnapshot['tasks'],
                                   pipelines: readonly RealtimePipelineSnapshot[]): RealtimeIndication {
    const task = latestRealtimeTask(tasks);
    if (task?.status === 'queued' || task?.status === 'running') return 'starting';
    const failedPipeline = task?.status === 'failed' ? task.result?.pipeline_id ?? null : undefined;
    // A failed start stays current while the server still holds its pipeline, or when it failed before a pipeline.
    if (failedPipeline === null
        || pipelines.some(p => p.id === failedPipeline || (!p.alive && p.error && !camerasChanged(p)))) return 'failed';
    if (pipelines.some(p => p.alive)) return 'running';
    return pipelines.some(camerasChanged) ? 'stopped' : 'off';
}
