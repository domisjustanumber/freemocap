import {useAppSelector} from '@/store/hooks';
import type {DetectorType, RtmPosePipeline} from '@/store/slices/mocap';
import type {RealtimeDetectorType} from '@/store/slices/realtime/realtime-types';

// Shared presentation choices for the capture popup and pipeline tree.
export const DETECTOR_OPTIONS: {label: string; value: DetectorType}[] = [
    {label: 'RTMW', value: 'rtmpose'},
    {label: 'MediaPipe', value: 'mediapipe'},
];

// Realtime processing also offers hands only.
export const REALTIME_DETECTOR_OPTIONS: {label: string; value: RealtimeDetectorType}[] = [
    ...DETECTOR_OPTIONS,
    {label: 'Hands only (MediaPipe)', value: 'mediapipe_hands'},
];

/**
 * An option of the one "Skeleton detection pipeline" drop-down: the pair of values that goes to the server. `pipeline`
 * is the RTMW pipeline; an option without one keeps the saved pipeline.
 */
export interface DetectionPipelineOption {
    label: string; value: string; detector: RealtimeDetectorType; pipeline?: RtmPosePipeline; disabledReason?: string;
}

// The posthoc settings offer these; realtime processing also offers hands only.
export const DETECTION_PIPELINE_OPTIONS: DetectionPipelineOption[] = [
    {label: 'RTMW', value: 'rtmpose', detector: 'rtmpose', pipeline: 'default'},
    {label: 'RTMW high res', value: 'rtmpose_high_res', detector: 'rtmpose', pipeline: 'high_res'},
    {label: 'MediaPipe', value: 'mediapipe', detector: 'mediapipe'},
];
export const REALTIME_DETECTION_PIPELINE_OPTIONS: DetectionPipelineOption[] = [
    ...DETECTION_PIPELINE_OPTIONS,
    {label: 'Hands only (MediaPipe)', value: 'mediapipe_hands', detector: 'mediapipe_hands'},
];

/** The option that a detector and an RTMW pipeline select. */
export const detectionPipelineValue = (detector: RealtimeDetectorType, pipeline: RtmPosePipeline): string =>
    detector === 'rtmpose' && pipeline === 'high_res' ? 'rtmpose_high_res' : detector;

export function useDetectorOptions<T extends {value: string}>(options: readonly T[]) {
    const reason = useAppSelector(state => state.connection.mediapipeUnavailableReason);
    return options.map(option => ({
        ...option,
        disabledReason: reason && ['mediapipe', 'mediapipe_hands', 'rtmw_mediapipe_hands'].includes(option.value)
            ? reason : undefined,
    }));
}
