import {pipelineChoice, type TrackingChoice} from '@/types/pipeline-selection';
import type {CameraNodeConfig, RealtimePipelineConfig} from './realtime-types';

/** Keep application settings separate from Tracker's server-generated recipes.
 * Resolved responses contain both, but a subsequent Apply can select a different
 * detector, board or confidence. Tracker must resolve that recipe from the new
 * settings; replaying the previous recipe either conflicts or uses an old schema.
 */
export function realtimePipelineSettings(config: RealtimePipelineConfig): RealtimePipelineConfig {
    const cameraSettings: CameraNodeConfig & {
        skeleton_tracker_config?: unknown;
        charuco_tracker_config?: unknown;
    } = {...config.camera_node_config};
    delete cameraSettings.skeleton_tracker_config;
    delete cameraSettings.charuco_tracker_config;
    if (cameraSettings.tracking_pipeline) cameraSettings.tracking_pipeline = pipelineChoice(cameraSettings.tracking_pipeline);
    return {...config, camera_node_config: cameraSettings};
}

/** The settings of the camera node for a choice of a pipeline. */
export const cameraTracking = ({selection, detectorType, geometryPath}: TrackingChoice<NonNullable<CameraNodeConfig['detector_type']>>): Partial<CameraNodeConfig> => ({
    tracking_pipeline: selection, ...(detectorType !== undefined ? {detector_type: detectorType} : {}), ...(geometryPath !== undefined ? {dlc_geometry_path: geometryPath} : {}),
});

/** DLC uses the existing triangulation controls, independently of model fitting. */
export function realtimeExecutionSettings(config: RealtimePipelineConfig, dlcProvider: 'cpu' | 'cuda'): RealtimePipelineConfig {
    const settings = realtimePipelineSettings(config);
    if (settings.camera_node_config.detector_type !== 'dlc') return settings;
    const triangulates = settings.aggregator_config.triangulation_enabled;
    return {
        ...settings,
        camera_node_config: {...settings.camera_node_config, charuco_tracking_enabled: false,
            ...(triangulates ? {} : {dlc_geometry_path: null})}, // the shape of an object needs 3D points
        // A pipeline has its own choice of an execution provider.
        skeleton_inference_node_config: settings.camera_node_config.tracking_pipeline ? settings.skeleton_inference_node_config
            : {...settings.skeleton_inference_node_config, execution_provider: dlcProvider},
        aggregator_config: {...settings.aggregator_config, skeleton_fitting_enabled: triangulates && !!settings.camera_node_config.dlc_geometry_path,
            center_of_mass_enabled: false},
    };
}

/** Server execution overrides must not erase the user's human-tracking preferences. */
export function acceptedRealtimeSettings(resolved: RealtimePipelineConfig, requested: RealtimePipelineConfig): RealtimePipelineConfig {
    const settings = realtimePipelineSettings(resolved);
    return requested.camera_node_config.detector_type === 'dlc' ? {
        ...settings,
        camera_node_config: {...settings.camera_node_config, charuco_tracking_enabled: requested.camera_node_config.charuco_tracking_enabled,
            ...(requested.camera_node_config.dlc_geometry_path ? {dlc_geometry_path: requested.camera_node_config.dlc_geometry_path} : {})},
        aggregator_config: requested.aggregator_config,
        skeleton_inference_node_config: requested.skeleton_inference_node_config,
    } : settings;
}
