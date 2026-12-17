import type {CameraGroupConfig, CameraStatus, Certification, CpuFallback, ModelDownload} from '@freemocap/client';

/** One camera group as reported in the server's pushed APP_STATE snapshot. */
export interface CameraGroupSnapshot {
    id: string;
    configs: Record<string, CameraGroupConfig>;
    /** skellycam's state of each camera, with its live `status`. */
    cameras: Record<string, {status: CameraStatus}>;
    alive: boolean;
    recording_in_progress: boolean;
}

/** One realtime pipeline in the snapshot (freemocap-only). */
export interface RealtimePipelineSnapshot {
    id: string;
    camera_group_id: string;
    camera_ids: string[];
    alive: boolean;
    /** Why a stopped pipeline stopped, while the server still holds it. */
    error?: string | null;
    /** `cameras_changed` when a camera change stopped it: an observed end, not a failure. */
    stop_cause?: string | null;
    /** Each EP that its loaded models use, in model order, with skellytracker's key, label and short name; empty until the models
     *  load. */
    execution_providers?: {execution_provider: string; label: string; short_name: string}[];
}

/** The `state` payload of an APP_STATE message. */
export interface AppStateSnapshot {
    camera_groups: Record<string, CameraGroupSnapshot>;
    realtime_pipelines: RealtimePipelineSnapshot[];
    /** The user cleared the live calibration: the server uses none until a calibration is selected or made. */
    calibration_cleared?: boolean;
    /** EP certification state; absent until the backend has read skellytracker's status once. */
    certification?: Certification;
    /** The model file download of the RTMPose pipeline choice, running or ended; absent before the first one. */
    model_download?: ModelDownload;
    /** Each running run whose Auto choice could not start its GPU provider, so it runs on the CPU. */
    cpu_fallbacks?: CpuFallback[];
    /** skellycam's count of camera device notifications, and that count at the start of the last detection: the camera
     * list of @skellycam/cameras detects again when they differ. */
    device_changes?: number | null;
    detected_changes?: number | null;
}

/** Full APP_STATE websocket message: the server's authoritative observed state,
 * pushed on connect and whenever it changes. */
export interface AppStateMessage {
    mediapipe_unavailable_reason?: string | null;
    server_pid: number;
    state: AppStateSnapshot;
}

/** Connectedness + server identity, all derived from the websocket. */
export interface ConnectionState {
    streamError: string | null;
    isConnected: boolean;
    mediapipeUnavailableReason: string | null;
    serverPid: number | null;
    cameraGroups: CameraGroupSnapshot[];
    realtimePipelines: RealtimePipelineSnapshot[];
    certification: Certification | null;
    modelDownload: ModelDownload | null;
    cpuFallbacks: CpuFallback[];
}
