import {createListenerMiddleware} from '@reduxjs/toolkit';
import type {RootState} from './root-state-types';
import {wsConnectionChanged} from './slices/connection/connection-slice';
import {fetchAllRecordings} from './slices/recording-status/recording-status-thunks';

export const recordingListListenerMiddleware = createListenerMiddleware();

const startListening = recordingListListenerMiddleware.startListening.withTypes<RootState>();
// Read the recording list again when the connection becomes connected (this covers a late server and a server
// restart), when a recording ends and when a processing task releases a recording, because the list holds no facts of
// a recording while a task owns it. The list shows the state of the current server.
startListening({
    predicate: (action, current, previous) => (wsConnectionChanged.match(action) && action.payload)
        || (current.connection.isConnected && (previous.recording.isRecording && !current.recording.isRecording
            || previous.pipelines.recordingOwners.some(owner => !current.pipelines.recordingOwners.some(
                item => item.recording.full_path === owner.recording.full_path)))),
    effect: async (_, api) => {
        // A read that still runs can have an older answer, and `fetchAllRecordings` skips a second read beside it.
        if (api.getState().recordingStatus.recordingsIsLoading) {
            await api.condition((_action, state) => !state.recordingStatus.recordingsIsLoading);
        }
        void api.dispatch(fetchAllRecordings());
    },
});
