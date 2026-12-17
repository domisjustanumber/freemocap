import type { RootState } from '@/store/root-state-types';

export const selectIsServerConnected = (state: RootState) => state.connection.isConnected;
export const selectServerPid = (state: RootState) => state.connection.serverPid;
export const selectConnectionCameraGroups = (state: RootState) => state.connection.cameraGroups;
export const selectConnectionRealtimePipelines = (state: RootState) => state.connection.realtimePipelines;
// The start check or the full benchmark runs (a run with no items): the server refuses a camera detect with
// `quick-check-running` until the run ends (ADR-D5NG, `QuickCheckManager.refuse_pipeline_start`).
export const selectCameraCheckRunning = (state: RootState) => (state.connection.certification?.run?.items.length ?? 1) === 0;
