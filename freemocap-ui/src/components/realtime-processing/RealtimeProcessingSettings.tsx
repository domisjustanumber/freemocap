import {RTMW_CONFIDENCE_THRESHOLD} from '@/types/rtmw-confidence';
import {useRealtimePipelineSync} from '@/hooks/useRealtimePipelineSync';
import {useExecutionProviderOptions} from '@/hooks/useExecutionProviderOptions';
import {DetectorSettingRows, type DetectorSettingsValue} from '@/components/mocap-setup/detector-setting-rows';
import {useDetectorOptions, REALTIME_DETECTION_PIPELINE_OPTIONS} from '@/components/mocap-setup/detector-options';
import TrackerSettingsDialog from '@/components/mocap-setup/tracker-settings-dialog';
import ProcessingOutline from '@/components/mocap-setup/processing-outline';
import {useSectionList} from '@/components/mocap-setup/section-list';
import type {ProcessingSection} from '@/components/mocap-setup/processing-sections';
import SkeletonAnchorSetting from '@/components/mocap-setup/skeleton-anchor-setting';
import SettingRow from '@/components/common/settings-layout/setting-row';
import SettingToggleSwitch from '@/components/common/settings-layout/setting-toggle-switch';
import SettingSelectInput from '@/components/common/settings-layout/setting-select-input';
import {TemporalFilterControls} from '@/components/control-panels/realtime-panel/TemporalFilterControls';
import {StreamingOutputsPanel} from '@/components/control-panels/streaming-outputs/StreamingOutputsPanel';
import {ButtonSm} from '@skellycam/style';
import {useTranslation} from 'react-i18next';
import {useAppDispatch, useAppSelector} from '@/store/hooks';
import {logPipelineTimesChanged} from '@/store/slices/mocap';
import {openPipelineMetricsWindow} from '@/services/electron-ipc/open-pipeline-metrics-window';
import './realtime-processing.css';
import '@/components/mocap-setup/mocap-processing.css';

type Section = 'tracking' | 'triangulation' | 'filtering' | 'reconstruction' | 'outputs';
const PREPROCESS_OPTIONS = [{value: 'auto', label: 'Auto'}, {value: 'cpu', label: 'CPU'}, {value: 'gpu', label: 'GPU'}] as const;

/** Presentation reuses posthoc sections; all commands and observations use the existing realtime interfaces. */
export default function RealtimeProcessingSettings({onClose}: {onClose: () => void}) {
    const detectorOptions = useDetectorOptions(REALTIME_DETECTION_PIPELINE_OPTIONS);
    const {t} = useTranslation();
    const dispatch = useAppDispatch();
    const logPipelineTimes = useAppSelector(state => state.mocap.config.logPipelineTimes);
    const {pipelineConfig, cameraNodeConfig: camera, aggregatorConfig: aggregator, applyOrUpdatePipelineConfig} = useRealtimePipelineSync();
    const provider = pipelineConfig.skeleton_inference_node_config.execution_provider ?? null;
    const device = pipelineConfig.skeleton_inference_node_config.execution_device ?? null;
    const providers = useExecutionProviderOptions(provider);
    const value: DetectorSettingsValue = {
        detector: camera.detector_type ?? 'rtmpose',
        provider, confidence: camera.rtmpose_confidence_threshold ?? RTMW_CONFIDENCE_THRESHOLD, device,
        pipeline: camera.rtmpose_pipeline ?? 'default',
    };
    const changeDetector = (change: Partial<DetectorSettingsValue>) => applyOrUpdatePipelineConfig({
        ...pipelineConfig,
        camera_node_config: {...camera,
            detector_type: change.detector ?? camera.detector_type,
            rtmpose_confidence_threshold: change.confidence ?? camera.rtmpose_confidence_threshold,
            rtmpose_pipeline: change.pipeline ?? camera.rtmpose_pipeline},
        skeleton_inference_node_config: {...pipelineConfig.skeleton_inference_node_config,
            execution_provider: change.provider !== undefined ? change.provider : provider,
            execution_device: change.device !== undefined ? change.device : device},
    });
    const toggle = (label: string, enabled: boolean, update: (enabled: boolean) => void) =>
        <SettingToggleSwitch label={label} isToggled={enabled} onToggle={update}/>;
    const sections: ProcessingSection<Section>[] = [
        {id: 'tracking', number: 1, title: '2D tracking', stage: null, summary: null,
            content: <>
                <SettingRow label="Track person" info={{title: 'Track person', text: 'Run the selected person detector on camera images.'}} control={toggle('Track person', camera.skeleton_tracking_enabled,
                    enabled => applyOrUpdatePipelineConfig({...pipelineConfig, camera_node_config: {...camera, skeleton_tracking_enabled: enabled}}))}/>
                <DetectorSettingRows value={value} onChange={changeDetector} detectors={detectorOptions}
                    providers={providers} context="realtime" rows="all"/>
                <SettingRow label="Track ChArUco board" info={{title: 'Track ChArUco board', text: 'Detect the configured ChArUco board alongside the person tracker.'}} control={toggle('Track ChArUco board', camera.charuco_tracking_enabled,
                    enabled => applyOrUpdatePipelineConfig({...pipelineConfig, camera_node_config: {...camera, charuco_tracking_enabled: enabled}}))}/>
                {import.meta.env.DEV && value.detector === 'rtmpose' && <SettingRow label="Legacy tracker (benchmark)" info={{title: 'Legacy tracker (benchmark)', // Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
                    text: 'Development only. Run the old skellytracker Tracker (YOLOX and RTMW x-l 256x192) instead of the 2.0 pipeline, to compare their timing in the pipeline metrics window. It runs on CPU or CUDA: Auto and TensorRT RTX use CUDA when it is usable, else CPU. Its scores are the old raw scores: points below 0.0025 are dropped, not the RTMW confidence threshold of 2.0 runs.'}} // Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
                    control={toggle('Legacy tracker (benchmark)', pipelineConfig.skeleton_inference_node_config.legacy_tracker_benchmark ?? false, enabled => applyOrUpdatePipelineConfig({ // Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
                        ...pipelineConfig, skeleton_inference_node_config: {...pipelineConfig.skeleton_inference_node_config, legacy_tracker_benchmark: enabled}}))}/>} {/* Deleted at skellytracker stage 2.4 (legacy tracker benchmark). */}
                {import.meta.env.DEV && value.detector === 'rtmpose' && <SettingRow label="Preprocess (benchmark)" info={{title: 'Preprocess (benchmark)',
                    text: 'Development only. Where skellytracker 2.0 prepares the frames for the models, to compare their timing in the pipeline metrics window. Auto: on the GPU with CUDA and TensorRT RTX, else on the CPU. CPU: all frame work on the CPU; only the models run on the execution provider. GPU: on the GPU with every execution provider that has it, else on the CPU with a warning. It does not change the legacy tracker.'}}
                    control={<SettingSelectInput label="Preprocess (benchmark)" value={pipelineConfig.skeleton_inference_node_config.preprocess ?? 'auto'}
                        options={PREPROCESS_OPTIONS} onChange={preprocess => applyOrUpdatePipelineConfig({
                            ...pipelineConfig, skeleton_inference_node_config: {...pipelineConfig.skeleton_inference_node_config, preprocess}})}/>}/>}
                <SettingRow label={t('logPipelineTimes')} info={{title: t('logPipelineTimes'), text: t('logPipelineTimesHint')}}
                    control={toggle(t('logPipelineTimes'), logPipelineTimes, enabled => dispatch(logPipelineTimesChanged(enabled)))}/>
                <SettingRow label="Pipeline metrics" info={{title: 'Pipeline metrics', text: 'Open the window that shows the time of each pipeline step, for real-time processing and for processing a recording. A run shows times only when "Log pipeline times (benchmark)" was on when the run started.'}}
                    control={<ButtonSm text={t('openPipelineMetrics')} iconClass="externallink-icon" className="setting-action-button"
                        textColor="text-white" onClick={() => void openPipelineMetricsWindow()}/>}/>
            </>},
        {id: 'triangulation', number: 2, title: 'Triangulation', stage: null, summary: null,
            toggle: toggle('Triangulation', aggregator.triangulation_enabled, enabled => applyOrUpdatePipelineConfig({
                ...pipelineConfig, aggregator_config: {...aggregator, triangulation_enabled: enabled}})),
            content: <p className="settings-note">Reconstruct 3D points from matching camera observations using the capture-volume calibration. Configure the calibration in the camera sidebar.</p>},
        {id: 'filtering', number: 3, title: 'Filtering and gap recovery', stage: null, summary: null,
            content: <TemporalFilterControls/>},
        {id: 'reconstruction', number: 4, title: 'Skeleton reconstruction', stage: null, summary: null,
            toggle: toggle('Fit skeleton', aggregator.skeleton_fitting_enabled, enabled => applyOrUpdatePipelineConfig({
                ...pipelineConfig, aggregator_config: {...aggregator, skeleton_fitting_enabled: enabled}})),
            content: <SkeletonAnchorSetting value={aggregator.anchor_segment_name} onChange={anchor_segment_name =>
                applyOrUpdatePipelineConfig({...pipelineConfig, aggregator_config: {...aggregator, anchor_segment_name}})}/>},
        // Folded at first: its panel asks the server for the outputs only while it is folded out.
        {id: 'outputs', number: null, title: 'Streaming outputs', stage: null, after: true, summary: null, folded: true,
            content: <StreamingOutputsPanel/>},
    ];
    const list = useSectionList(sections, false);
    return <TrackerSettingsDialog title="Real-time processing settings" onClose={onClose}>
        <div className="mp-body realtime-processing-layout">
            <ProcessingOutline sections={sections} active={list.active} playback={false} states={null}
                label="Real-time processing stages" afterTitle="Outputs" onPick={list.pick}/>
            <main className="mp-main">{list.view}</main>
        </div>
    </TrackerSettingsDialog>;
}
