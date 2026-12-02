import type {DetectorType} from '@/store/slices/mocap';
import type {RealtimeDetectorType} from '@/store/slices/realtime/realtime-types';

// Shared presentation choices for the capture popup, pipeline tree and post-hoc setup.
export const DETECTOR_OPTIONS: {label: string; value: DetectorType}[] = [
    {label: 'RTMW', value: 'rtmpose'},
    {label: 'MediaPipe', value: 'mediapipe'},
];

// Realtime processing also offers hands only.
export const REALTIME_DETECTOR_OPTIONS: {label: string; value: RealtimeDetectorType}[] = [
    ...DETECTOR_OPTIONS,
    {label: 'Hands only (MediaPipe)', value: 'mediapipe_hands'},
];
