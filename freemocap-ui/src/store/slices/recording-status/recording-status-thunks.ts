import {serverClient} from '@/services/server/sdk';
import {createAsyncThunk} from '@reduxjs/toolkit';
import {RootState} from '@/store/root-state-types';
import {serverUrls} from '@/services';
import {getDetailedErrorMessage} from '@/store/slices/thunk-helpers';
import {RecordingStatus, RecordingStatusSummary} from '@/types/recording-status';
import {RecordingLayoutValidation} from '@/store/slices/active-recording/recording-structure';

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

export const fetchAllRecordings = createAsyncThunk<
    { recordings: RecordingListEntry[]; fetchedAt: number },
    { recordingParentDirectory?: string | null } | undefined,
    { state: RootState }
>(
    'recordingStatus/fetchAll',
    async (options) => {
        const response = await serverClient().responses.recordings_list_recordings({query:{recording_parent_directory:options?.recordingParentDirectory},});
        if (!response.ok) {
            throw new Error(`Failed to fetch recordings: ${response.status}`);
        }
        const recordings: RecordingListEntry[] = await response.json();
        return { recordings, fetchedAt: Date.now() };
    },
    {condition: (_, {getState}) => !getState().recordingStatus.recordingsIsLoading}
);
