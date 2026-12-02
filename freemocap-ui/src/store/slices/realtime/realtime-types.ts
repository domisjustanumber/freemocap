import {CameraMatchingOptions, defaultCameraMatchingOptions} from '@/types/camera-matching';
import type {TemporalConfig, TemporalStatus} from '@/types/temporal-config';
import {RTMW_CONFIDENCE_THRESHOLD} from '@/types/rtmw-confidence';
import {DetectorType, ExecutionProviderName, RTMPoseModelName} from "@/store/slices/mocap";

export interface CharucoBoardConfigForPipeline {
    squares_x: number;
    squares_y: number;
    square_length_mm: number;
    marker_length_ratio?: number;
    aruco_dictionary_enum?: number;
}

/** Hands only is a realtime choice: the posthoc settings do not offer it, and it saves nothing. */
export type RealtimeDetectorType = DetectorType | 'mediapipe_hands';

export interface CameraNodeConfig {
    charuco_tracking_enabled: boolean;
    skeleton_tracking_enabled: boolean;
    charuco_board?: CharucoBoardConfigForPipeline;
    detector_type?: RealtimeDetectorType;
    rtmpose_model_name?: RTMPoseModelName;
    rtmpose_confidence_threshold?: number;
    mediapipe_num_hands?: 2;
}

export interface RealtimeSkeletonInferenceNodeConfig {
    max_batch_size?: number;
    /** null = auto-select the best available provider. */
    execution_provider?: ExecutionProviderName | null;
    /** A skellytracker device key of the chosen EP; null = skellytracker's choice. */
    execution_device?: string | null;
    /** The old skellytracker Tracker (YOLOX + RTMW) on cpu or cuda, to compare it with 2.0; realtime only. */ // Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
    legacy_tracker_benchmark?: boolean; // Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
    /** Where skellytracker preprocesses the frames, for a benchmark: auto (its default), cpu or gpu. */
    preprocess?: 'auto' | 'cpu' | 'gpu';
}

export interface RealtimeAggregatorNodeConfig {
    reference_transform: {matrix: number[]} | null;
    camera_matching: CameraMatchingOptions;
    calibration_toml_path: string | null;
    triangulation_enabled: boolean;
    realtime_filter_config?: TemporalConfig;
    anchor_segment_name: string;
    center_of_mass_enabled: boolean;
    skeleton_fitting_enabled: boolean;
}

export interface RealtimePipelineConfig {
    camera_node_config: CameraNodeConfig;
    /** Set from the saved `mocap.config.logPipelineTimes` on every apply. */
    log_pipeline_times?: boolean;
    skeleton_inference_node_config: RealtimeSkeletonInferenceNodeConfig;
    aggregator_config: RealtimeAggregatorNodeConfig;
}

export const defaultRealtimePipelineConfig: RealtimePipelineConfig = {
    camera_node_config: {
        charuco_tracking_enabled: true,
        skeleton_tracking_enabled: true,
        detector_type: "rtmpose",
        rtmpose_model_name: "rtmw-x-l_256x192",
        rtmpose_confidence_threshold: RTMW_CONFIDENCE_THRESHOLD,
        mediapipe_num_hands: 2,
    },
    skeleton_inference_node_config: {
        execution_provider: null,
        execution_device: null,
    },
    aggregator_config: {
        reference_transform: null,
        camera_matching: {...defaultCameraMatchingOptions},
        calibration_toml_path: null,
        triangulation_enabled: true,
        anchor_segment_name: "pelvis",
        center_of_mass_enabled: true,
        skeleton_fitting_enabled: true,
    },
};

// ==================== API Request/Response ====================

export interface PipelineApplyRequest {
    realtime_config: RealtimePipelineConfig;
}

export interface PipelineApplyResponse {
    resolved_config: RealtimePipelineConfig;
    camera_group_id: string;
    pipeline_id: string;
}

// ==================== Redux State ====================

export interface PipelineState {
    applyPending: boolean;
    applyRequestId: string | null;
    closeRequestId: string | null;
    temporalStatus: TemporalStatus | null;
    temporalLoading: boolean;
    temporalError: string | null;
    pipelineConfig: RealtimePipelineConfig;
    cameraGroupId: string | null;
    pipelineId: string | null;
    isConnected: boolean;
    isLoading: boolean;
    error: string | null;
    /** The server's current reason for a stopped pipeline; `error` shows it once each time it changes. */
    stopReason: string | null;
}
