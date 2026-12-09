import type {OperationInput} from '@freemocap/client';
import {serverClient, recordingRequest} from '@/services/server/sdk';
import {serverUrls} from '@/constants/server-urls';
import {recordingLocationFromPath} from './recording-location';
import {getDetailedErrorMessage} from '@/store/slices/thunk-helpers';

export function recordingExportUrl(path: string, resource: '/exports' | '/export-options'): string {
    const location = recordingLocationFromPath(path);
    return serverUrls.recordingResource(location.recordingId, resource, location.recordingParentDirectory);
}

export const RECORDING_BUSY_TEXT = 'The recording is in use by a run. The export options show when the run ends.';

/** The text of a failed export-options read: one sentence for `recording_busy`, else the server's message, never raw JSON. */
export async function exportOptionsErrorText(response: Response): Promise<string> {
    const body = await response.json().catch(() => null);
    if ((body?.code ?? body?.detail?.code) === 'recording_busy') return RECORDING_BUSY_TEXT;
    const message = typeof body?.detail === 'string' ? body.detail : body?.detail?.message ?? body?.message;
    return typeof message === 'string' && message ? message : `The export options could not be read (HTTP ${response.status}).`;
}

export async function createRecordingExport(path: string, options: OperationInput<'create_export_freemocap_recordings__recording_id__exports_post'>['body'], signal?: AbortSignal): Promise<{task_id: string}> {
    const response = await serverClient().responses.create_export_freemocap_recordings__recording_id__exports_post({...recordingRequest(path),headers: {'Content-Type': 'application/json'}, body: options, signal});
    if (!response.ok) throw new Error(await getDetailedErrorMessage(response));
    return response.json();
}

/** Aborting observation does not silently cancel work on the server. */
export async function waitForTaskResult<T>(taskId: string, signal?: AbortSignal): Promise<T> {
    for (;;) {
        signal?.throwIfAborted();
        const response = await serverClient().responses.get_task_freemocap_tasks__task_id__get({path:{task_id:taskId},signal});
        if (!response.ok) throw new Error(await getDetailedErrorMessage(response));
        const task = await response.json();
        if (task.status === 'complete') {
            if (task.result === null || task.result === undefined) throw new Error('Task completed without an export result');
            return task.result as T;
        }
        if (task.status === 'failed' || task.status === 'cancelled') throw new Error(task.error ?? task.progress.detail);
        if (task.status !== 'queued' && task.status !== 'running') throw new Error(`Unknown task status: ${task.status}`);
        await new Promise<void>((resolve, reject) => {
            const abort = () => {clearTimeout(timer); reject(signal?.reason);};
            const timer = setTimeout(() => {signal?.removeEventListener('abort', abort); resolve();}, 500);
            signal?.addEventListener('abort', abort, {once: true});
        });
    }
}
