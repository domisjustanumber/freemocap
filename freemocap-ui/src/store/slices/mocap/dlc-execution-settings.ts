import {PROCESSING_STAGES, type ResumeStage} from '@/services/recording/posthoc-processing';

const order = (stage: ResumeStage) => PROCESSING_STAGES.findIndex(([name]) => name === stage);

/** Execution projection leaves the user's human reconstruction/export settings intact.
 * `provider` null: a pipeline has its own choice of an execution provider. `start` is the stage that the user selected.
 */
export function dlcPosthocExecutionSettings(detectorType: string, provider: 'cpu' | 'cuda' | null = 'cpu', triangulate = false, geometryPath?: string | null,
    start: ResumeStage = 'observations') {
    if (detectorType !== 'dlc') return {};
    const stopStage: ResumeStage = !triangulate ? 'observations' : geometryPath ? 'reconstruction' : 'filtering';
    return {
        startStage: order(start) <= order(stopStage) ? start : 'observations' as const, stopStage,
        executionProvider: provider, ...(provider ? {graphExecutionProvider: provider} : {}),
        exportToBlender: false, charucoTrackingEnabled: false,
        scientificExports: {formats: [], data: []},
        ...(triangulate ? {dlcGeometryPath: geometryPath ?? null} : {calibrationTomlPath: null}),
    };
}
