import {serverUrls} from '@/constants/server-urls';
import {recordingLocationFromPath} from './recording-location';

export function recordingProcessingUrl(path: string, resource: '/processing' | '/stages' = '/processing'): string {
    const location = recordingLocationFromPath(path);
    return serverUrls.recordingResource(location.recordingId, resource, location.recordingParentDirectory);
}

export const PROCESSING_STAGES = [
    ['observations', '2D tracking (SkellyTracker)'],
    ['triangulation', 'Triangulation (3D points)'],
    ['filtering', 'Gap filling and filtering'],
    ['scale_fit', 'Person scale fitting'],
    ['reconstruction', 'Skeleton reconstruction and biomechanics'],
] as const;
export type ResumeStage = typeof PROCESSING_STAGES[number][0];
export interface StageSelection {startStage: ResumeStage; stopStage?: ResumeStage; baseRunId: number; sensorGroup?: string;
    runSaveMode?: 'overwrite' | 'new_run';
    graphAnnotate?: boolean;
}

export interface ProcessRequest extends Partial<StageSelection> {
    /** The recording to process; the active recording when absent. */
    recordingPath?: string;
    /** The app sends the request by itself after a recording, so a missing calibration asks the person (ADR-YM2H). */
    automatic?: boolean;
}
