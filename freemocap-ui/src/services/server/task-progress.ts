import type {ThunkDispatch, UnknownAction} from '@reduxjs/toolkit';
import type {RootState} from '@/store/root-state-types';
import type {TaskRegistrySnapshot} from './transport/message-contract';
import {taskSnapshotReceived, PipelinePhase, PipelineType} from '@/store/slices/pipelines/pipelines-slice';
import {fetchPlaybackBundle, recordingPlaybackInvalidated} from '@/store/slices/playback-data/playback-data-slice';
import {loadCalibrationForRecording} from '@/store/slices/calibration/calibration-thunks';

export function applyTaskSnapshot(
    snapshot: TaskRegistrySnapshot,
    before: RootState['pipelines'],
    dispatch: ThunkDispatch<RootState, unknown, UnknownAction>,
): void {
    if (before.serverInstanceId === snapshot.server_instance_id && snapshot.revision <= before.registryRevision) return;
    dispatch(taskSnapshotReceived(snapshot));
    for (const owner of snapshot.recording_owners) {
        dispatch(recordingPlaybackInvalidated({recordingId: owner.recording.recording_name,
            recordingParentDirectory: owner.recording.base_directory}));
    }
    for (const owner of before.recordingOwners) {
        if (!snapshot.recording_owners.some(item => item.recording.full_path === owner.recording.full_path)) {
            void dispatch(fetchPlaybackBundle({recordingId: owner.recording.recording_name,
                recordingParentDirectory: owner.recording.base_directory}));
        }
    }
    for (const task of snapshot.tasks) {
        if (!task.recording || (task.task_type !== PipelineType.MOCAP && task.task_type !== PipelineType.CALIBRATION)) continue;
        const recording = task.recording;
        const previous = before.serverInstanceId === snapshot.server_instance_id ? before.activePipelines[task.task_id] : undefined;
        const previouslyTerminal = previous?.phase === PipelinePhase.COMPLETE || previous?.phase === PipelinePhase.FAILED;
        const blocked = snapshot.recording_owners.some(owner => owner.recording.full_path === recording.full_path);
        const wasBlocked = before.recordingOwners.some(owner => owner.recording.full_path === recording.full_path);
        if (task.status === 'complete' && !blocked && (!previouslyTerminal || wasBlocked)) {
            void dispatch(fetchPlaybackBundle({recordingId: recording.recording_name,
                recordingParentDirectory: recording.base_directory}));
            if (task.task_type === PipelineType.CALIBRATION) {
                void dispatch(loadCalibrationForRecording({recordingId: recording.recording_name,
                    recordingParentDirectory: recording.base_directory}));
            }
        }
    }
    // The slices hold one busy flag per task type: only the current task of the type may set it.
    for (const [type, action] of [[PipelineType.MOCAP, 'mocap/posthocProgressReceived'],
        [PipelineType.CALIBRATION, 'calibration/calibrationPipelineProgressReceived']] as const) {
        const task = currentTask(snapshot.tasks, type);
        if (!task) continue;
        const previous = before.serverInstanceId === snapshot.server_instance_id ? before.activePipelines[task.task_id] : undefined;
        const terminal = (status: string | undefined) => status === 'complete' || status === 'failed' || status === 'cancelled';
        // An end already applied is not applied again: a later start sets the busy flag before its task is listed.
        if (terminal(task.status) && terminal(previous?.taskStatus)) continue;
        dispatch({type: action, payload: task.progress});
    }
}

/** The current task of a type: the newest one that runs, else the newest one. The server lists retained ended tasks too. */
export function currentTask(tasks: TaskRegistrySnapshot['tasks'], type: string): TaskRegistrySnapshot['tasks'][number] | null {
    const own = tasks.filter(task => task.task_type === type && task.recording);
    const running = own.filter(task => task.status === 'queued' || task.status === 'running');
    return (running.length ? running : own).reduce<TaskRegistrySnapshot['tasks'][number] | null>((latest, task) =>
        !latest || Date.parse(task.created_at) >= Date.parse(latest.created_at) ? task : latest, null);
}
