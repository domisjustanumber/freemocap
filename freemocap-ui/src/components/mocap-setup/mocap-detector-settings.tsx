import {useExecutionProviderOptions} from "@/hooks/useExecutionProviderOptions";
import {useAppDispatch, useAppSelector} from '@/store/hooks';
import {
    mocapCharucoTrackingChanged, executionProviderNoticeDismissed, oldConfidenceThresholdAnswered, selectExecutionProviderMigration,
    selectOldConfidenceThreshold,
} from '@/store/slices/mocap';
import SettingRow from '@/components/common/settings-layout/setting-row';
import SettingsGroupHeading from '@/components/common/settings-layout/settings-group-heading';
import SettingToggleSwitch from '@/components/common/settings-layout/setting-toggle-switch';
import {useMocap} from '@/hooks/useMocap';
import {RTMW_CONFIDENCE_THRESHOLD} from '@/types/rtmw-confidence';
import {useDetectorOptions, DETECTOR_OPTIONS} from './detector-options';
import {LegacyExecutionProviderNotice} from './legacy-execution-provider-notice';
import {OldConfidenceThresholdPrompt} from './old-confidence-threshold-prompt';
import {BOARD_GROUP_INFO, CHARUCO_INFO, DetectorSettingRows, type DetectorSettingsValue} from './detector-setting-rows';

export default function MocapDetectorSettings() {
    const detectorOptions = useDetectorOptions(DETECTOR_OPTIONS);
    const dispatch = useAppDispatch();
    const detectBoard = useAppSelector(state => state.mocap.config.charucoTrackingEnabled);
    const migration = useAppSelector(selectExecutionProviderMigration);
    const oldThreshold = useAppSelector(selectOldConfidenceThreshold);
    const {
        detectorType,
        rtmPoseModelName,
        rtmPoseConfidenceThreshold,
        executionProvider,
        executionDevice,
        setDetectorType,
        setRtmPoseModelName,
        setRtmPoseConfidenceThreshold,
        setExecutionProvider,
        setExecutionDevice,
    } = useMocap();
    const executionProviderOptions = useExecutionProviderOptions(executionProvider);

    const detector = detectorType ?? "rtmpose";
    const value: DetectorSettingsValue = {
        detector,
        model: rtmPoseModelName ?? "rtmw-x-l_256x192",
        provider: executionProvider ?? null,
        device: executionDevice ?? null,
        confidence: rtmPoseConfidenceThreshold ?? RTMW_CONFIDENCE_THRESHOLD,
    };
    /** Each field the rows report goes to its own setting in the store. */
    const applyChange = (change: Partial<DetectorSettingsValue>) => {
        // The posthoc rows offer only DETECTOR_OPTIONS, never hands only.
        if (change.detector !== undefined && change.detector !== 'mediapipe_hands') setDetectorType(change.detector);
        if (change.provider !== undefined) setExecutionProvider(change.provider);
        if (change.device !== undefined) setExecutionDevice(change.device);
        if (change.model !== undefined) setRtmPoseModelName(change.model);
        if (change.confidence !== undefined) setRtmPoseConfidenceThreshold(change.confidence);
    };

    return <>
        {migration && <LegacyExecutionProviderNotice migration={migration} providers={executionProviderOptions.providers}
            onDismiss={() => dispatch(executionProviderNoticeDismissed())}/>}
        {oldThreshold !== null && <OldConfidenceThresholdPrompt saved={oldThreshold}
            onAnswer={answer => dispatch(oldConfidenceThresholdAnswered(answer))}/>}
        <DetectorSettingRows value={value} onChange={applyChange} detectors={detectorOptions}
            providers={executionProviderOptions} context="posthoc" rows="all"/>

        <SettingsGroupHeading text="Board" info={BOARD_GROUP_INFO}/>
        <SettingRow label="Detect and reconstruct Charuco board" info={CHARUCO_INFO}
            control={<SettingToggleSwitch label="Detect and reconstruct Charuco board" isToggled={detectBoard}
                onToggle={enabled => dispatch(mocapCharucoTrackingChanged(enabled))}/>}/>
    </>;
}
