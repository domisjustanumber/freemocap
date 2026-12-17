import {serverClient} from '@/services/server/sdk';
import {createAsyncThunk} from '@reduxjs/toolkit';
import {RootState} from '@/store/root-state-types';
import {serverUrls} from '@/services';
import {getDetailedErrorMessage} from '@/store/slices/thunk-helpers';
import {RecordingStatus, RecordingStatusSummary} from '@/types/recording-status';
import {RecordingLayoutValidation} from '@/store/slices/active-recording/recording-structure';
import {recordingPathKey} from '@/services/recording/recording-location';

/** null means "not known": the server reads no file of a recording that a processing task owns. */
export interface RecordingListEntry {
    name: string;
    path: string;
    video_count: number | null;
    total_size_bytes: number | null;
    created_timestamp: string | null;
    total_frames: number | null;
    duration_seconds: number | null;
    fps: number | null;
    status_summary: RecordingStatusSummary | null;
    status: RecordingStatus | null;
    layout_validation: RecordingLayoutValidation | null;
}

export const fetchRecordingStatus = createAsyncThunk<
    { recordingId: string; status: RecordingStatus },
    { recordingId: string; recordingParentDirectory?: string | null },
    { state: RootState; rejectValue: { recordingId: string; error: string } }
>(
    'recordingStatus/fetch',
    async ({recordingId, recordingParentDirectory}, {rejectWithValue}) => {
        try {
            const response = await serverClient().responses.recordings_get_recording_status({path:{recording_id:recordingId},query:{recording_parent_directory:recordingParentDirectory},});
            if (!response.ok) {
                return rejectWithValue({recordingId, error: await getDetailedErrorMessage(response)});
            }
            const status = (await response.json()) as RecordingStatus;
            return {recordingId, status};
        } catch (e) {
            return rejectWithValue({
                recordingId,
                error: e instanceof Error ? e.message : 'Unknown error',
            });
        }
    }
);

/** The folders of the recording list: the default folder of the server (null), the folder that new recordings are
 * saved to, and the folder of the open recording, which is the folder of a new take in a timestamp subfolder. */
export const selectRecordingListFolders = (state: RootState): (string | null)[] => {
    const {recordingDirectory, config} = state.recording;
    const saveFolder = config.createSubfolder && config.customSubfolderName
        ? `${recordingDirectory}/${config.customSubfolderName}` : recordingDirectory;
    return [...new Set([null, saveFolder, state.activeRecording.baseDirectory])];
};

export const fetchAllRecordings = createAsyncThunk<
    { recordings: RecordingListEntry[]; fetchedAt: number },
    void,
    { state: RootState }
>(
    'recordingStatus/fetchAll',
    async (_, {getState}) => {
        const reads = await Promise.allSettled(selectRecordingListFolders(getState()).map(async folder => {
            const response = await serverClient().responses.recordings_list_recordings({query:{recording_parent_directory:folder ?? undefined},});
            if (!response.ok) {
                throw new Error(`Failed to fetch recordings: ${response.status}`);
            }
            return await response.json() as RecordingListEntry[];
        }));
        // A missing or unreadable folder adds nothing; the list fails only when no folder could be read.
        const lists = reads.flatMap(read => read.status === 'fulfilled' ? [read.value] : []);
        if (!lists.length) throw (reads[0] as PromiseRejectedResult).reason;
        const byPath = new Map(lists.flat().map(recording => [recordingPathKey(recording.path), recording]));
        // Newest first by name, as the server sorts one folder.
        const recordings = [...byPath.values()].sort((a, b) => a.name < b.name ? 1 : a.name > b.name ? -1 : 0);
        return { recordings, fetchedAt: Date.now() };
    },
    {condition: (_, {getState}) => !getState().recordingStatus.recordingsIsLoading}
);
