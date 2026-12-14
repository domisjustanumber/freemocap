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
/** The choice of a run that the app starts by itself after a recording (Auto Process Mocap). The server decides if the
 *  calibration file exists. When it does not, the run ends after 2D tracking (ADR-YM2H). */
export const AUTO_PROCESS = {skip3dWithoutCalibration: true} as const;

export interface StageSelection {startStage: ResumeStage; stopStage?: ResumeStage; baseRunId: number; sensorGroup?: string;
    runSaveMode?: 'overwrite' | 'new_run';
    graphAnnotate?: boolean;
}
