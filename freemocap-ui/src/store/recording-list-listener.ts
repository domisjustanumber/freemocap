import {createListenerMiddleware} from '@reduxjs/toolkit';
import type {RootState} from './root-state-types';
import {wsConnectionChanged} from './slices/connection/connection-slice';
import {fetchAllRecordings} from './slices/recording-status/recording-status-thunks';

export const recordingListListenerMiddleware = createListenerMiddleware();

const startListening = recordingListListenerMiddleware.startListening.withTypes<RootState>();
// Read the recording list again when the connection becomes connected (this covers a late server and a server
// restart) and when a recording ends. The list shows the state of the current server.
startListening({
    predicate: (action, current, previous) => (wsConnectionChanged.match(action) && action.payload)
        || (current.connection.isConnected && previous.recording.isRecording && !current.recording.isRecording),
    effect: (_, api) => { void api.dispatch(fetchAllRecordings()); },
});
