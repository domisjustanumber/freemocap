/** Execution projection leaves the user's human reconstruction/export settings intact.
 * `provider` null: a pipeline has its own choice of an execution provider. */
export function dlcPosthocExecutionSettings(detectorType: string, provider: 'cpu' | 'cuda' | null = 'cpu', triangulate = false, geometryPath?: string | null) {
    return detectorType === 'dlc' ? {
        startStage: 'observations' as const, stopStage: triangulate ? (geometryPath ? 'reconstruction' as const : 'filtering' as const) : 'observations' as const,
        executionProvider: provider, ...(provider ? {graphExecutionProvider: provider} : {}),
        exportToBlender: false, charucoTrackingEnabled: false,
        scientificExports: {formats: [], data: []},
        ...(triangulate ? {} : {calibrationTomlPath: null}),
    } : {};
}
