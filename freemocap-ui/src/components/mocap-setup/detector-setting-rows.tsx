// The skeleton detector's setting rows, shared by the posthoc Mocap processing window and the realtime processing
// controls. Everything arrives through props: the caller owns the store and the server's provider list.
import type {ReactNode} from 'react';
import SettingRow from '@/components/common/settings-layout/setting-row';
import SettingSelectInput from '@/components/common/settings-layout/setting-select-input';
import {ValueSelector} from '@skellycam/style';
import type {RtmPosePipeline} from '@/store/slices/mocap';
import type {ExecutionProviderName} from '@/types/execution-provider';
import type {RealtimeDetectorType} from '@/store/slices/realtime/realtime-types';
import type {ExecutionProviderChoices} from '@/hooks/useExecutionProviderOptions';
import {AutoOffersNote} from './execution-provider-info';
import {QuickCheckPanel} from './quick-check-panel';
import {EpPackPanel} from './ep-pack-panel';
import {ModelFilesNote} from './model-files-note';
import {ExecutionProviderControl} from './provider-choice';
import {type DetectionPipelineOption, detectionPipelineValue} from './detector-options';

export const DETECTOR_INFO = {
    title: "Skeleton detection pipeline",
    text: <>
        <p><strong>RTMW</strong> — body, hand and face keypoints from the wholebody model (256x192 input), following YOLOX
            person detection.</p>
        <p><strong>RTMW high res</strong> — the same model family with a larger input (384x288): more accurate for small
            or far persons, and slower. It needs its own model files (about 115 to 230 MB).</p>
        <p><strong>MediaPipe</strong> — separate pose, cropped hand and face detectors.</p>
        <p>The quick check of an execution provider always runs the RTMW pipeline.</p>
        <p><em>The pipeline decides which parameters below apply.</em></p>
    </>,
};

export const DEVICE_INFO = {
    title: 'Device',
    text: <p>The GPU that the chosen execution provider runs on. <strong>Auto</strong> lets SkellyTracker choose.</p>,
};

/** A device as the select shows it: its name and VRAM, as skellytracker gives them, and the marker of its state (F9). */
const deviceLabel = ({key, name, vram_total_bytes, marker}: {key: string; name: string | null; vram_total_bytes: number | null; marker?: string}) =>
    `${name ?? key}${vram_total_bytes === null ? '' : ` (${(vram_total_bytes / 2 ** 30).toFixed(1)} GiB)`}${marker ? ` (${marker})` : ''}`;

export const CONFIDENCE_INFO = {
    title: "Confidence threshold",
    text: <>
        <p>Keypoints detected below this confidence are <strong>discarded before triangulation</strong>, so they never contribute to a 3D estimate.</p>
        <p>The confidence runs from 0 to 1; 0.5 means even odds that the point is present and close to its true position.</p>
        <p><em>Raise it to reject noisy detections; lower it to keep sparse ones and rely on outlier rejection instead.</em></p>
    </>,
};

export const CHARUCO_INFO = {
    title: "ChArUco board detection settings",
    text: <>
        <p><strong>Board layout and square size</strong> come from ChArUco Board Settings.</p>
        <p><strong>AUTO</strong> selects the layout. You must still enter the <em>measured square size.</em></p>
    </>,
};

export const BOARD_GROUP_INFO = {
    title: "Board",
    text: <>
        <p>A ChArUco board detected alongside the skeleton, reconstructed as its own rigid object in the same capture volume.</p>
        <p><em>Useful as a known reference for the ground plane and for checking reconstruction accuracy against a real measured object.</em></p>
    </>,
};

interface Info {title: string; text: ReactNode}

/**
 * What the realtime Skeleton Setup dialog said under its detector choice. The realtime detector row shows the
 * selected detector's note in its explanation; what runs on which hardware comes from SkellyTracker's EP sentences.
 */
export const REALTIME_DETECTOR_NOTES = {
    rtmpose: '133 keypoints (body, hands, face) via YOLOX + RTMW. Uses GPU batched inference when available.',
    mediapipe: 'Body + hands + face via MediaPipe. CPU-only; runs per-camera without GPU batching.',
    mediapipe_hands: 'Up to four hands via MediaPipe, 21 keypoints per hand, no body. CPU-only. Real-time only: nothing is saved.',
} satisfies Partial<Record<RealtimeDetectorType, string>>;

/** An explanation with a note as one more paragraph after its own. */
const withNote = (info: Info, note: string): Info =>
    ({title: info.title, text: <>{typeof info.text === 'string' ? <p>{info.text}</p> : info.text}<p>{note}</p></>});
/** An explanation with each detector's note, by detector. */
const withDetectorNotes = (info: Info): Map<string, Info> =>
    new Map(Object.entries(REALTIME_DETECTOR_NOTES).map(([detector, note]) => [detector, withNote(info, note)]));

// Built once, so a row's explanation is the same object on every render.
const REALTIME_DETECTOR_INFO = withDetectorNotes(DETECTOR_INFO);

export interface DetectorSettingsValue {
    detector: RealtimeDetectorType; provider: ExecutionProviderName | null; confidence: number; pipeline: RtmPosePipeline;
    /** A skellytracker device key of the chosen EP; null = skellytracker's choice. */
    device: string | null;
}

interface DetectorSettingRowsProps {
    value: DetectorSettingsValue;
    /** Receives only the fields a control changes. */
    onChange: (change: Partial<DetectorSettingsValue>) => void;
    /** The options of the "Skeleton detection pipeline" drop-down. */
    detectors: readonly DetectionPipelineOption[];
    /** The server's execution provider choices (the one with no value is Auto), their explanation, and which detectors take one. */
    providers: ExecutionProviderChoices;
    context: 'posthoc' | 'realtime';
    /** 'key' is the detection pipeline row. 'all' is every row the detector has. */
    rows: 'all' | 'key';
    /** What the rows belong to is switched off: they stay on screen, dimmed. */
    inactive?: boolean;
}

export function DetectorSettingRows({value, onChange, detectors, providers, context, rows, inactive = false}: DetectorSettingRowsProps) {
    const {detector} = value;
    const all = rows === 'all';
    const rtmw = detector === 'rtmpose';
    const realtime = context === 'realtime';
    const detectorInfo = (realtime && REALTIME_DETECTOR_INFO.get(detector)) || DETECTOR_INFO;
    const takesProvider = all && providers.takesExecutionProvider(detector);
    const devices = takesProvider ? providers.devicesOf(value.provider) : [];
    const {quickCheck} = providers;
    /** An EP or device choice: one that needs a check opens the prompt and leaves the selection as it is (F1, F6, F9). */
    const choose = (provider: ExecutionProviderName | null, device: string | null, change: Partial<DetectorSettingsValue>) => {
        const pair = providers.pairToCheck(provider, device);
        quickCheck.choose(pair && provider !== null ? {pair, change: {provider, device}} : null);
        if (!pair) onChange(change);
        return !pair;
    };

    return <>
        {/* In the posthoc section the detector reframes every row beneath it, so it leads the section. One option is the
            pair of the detector and its RTMW pipeline that goes to the server. */}
        <SettingRow promoted={context === 'posthoc'} inactive={inactive} label="Skeleton detection pipeline" info={detectorInfo}
            control={<SettingSelectInput label="Skeleton detection pipeline" value={detectionPipelineValue(detector, value.pipeline)}
                options={detectors}
                onChange={(selected: string) => {
                    const option = detectors.find(candidate => candidate.value === selected)!;
                    quickCheck.choose();
                    onChange(option.pipeline ? {detector: option.detector, pipeline: option.pipeline} : {detector: option.detector});
                }}/>}/>
        {rtmw && <ModelFilesNote source={providers.modelFiles} pipeline={value.pipeline}/>}

        {takesProvider && <SettingRow inactive={inactive} label="Execution provider" info={providers.info}
            control={<ExecutionProviderControl value={value.provider} setting={context} pipeline={value.pipeline} providers={providers}
                options={providers.options.map(option => ({...option, value: option.value ?? 'auto'}))}
                onChange={(provider: string) => {
                    const chosen = provider === 'auto' ? null : provider;
                    return choose(chosen, null, {provider: chosen, device: null});
                }}/>}/>}

        {takesProvider && value.provider === null && <AutoOffersNote offers={providers.autoOffers} providers={providers.providers}/>}

        {devices.length > 1 && <SettingRow inactive={inactive} label="Device" info={DEVICE_INFO}
            control={<SettingSelectInput label="Device" value={value.device ?? 'auto'}
                options={[{label: 'Auto', value: 'auto'}, ...devices.map(device => ({label: deviceLabel(device), value: device.key}))]}
                onChange={(device: string) => {
                    const chosen = device === 'auto' ? null : device;
                    choose(value.provider, chosen, {device: chosen});
                }}/>}/>}

        {takesProvider && <QuickCheckPanel value={value} onChange={onChange} providers={providers}/>}
        {takesProvider && <EpPackPanel providers={providers}/>}

        {all && rtmw && <SettingRow inactive={inactive} label="Confidence threshold" info={CONFIDENCE_INFO}
            control={<ValueSelector ariaLabel="Confidence threshold" value={value.confidence} min={0} max={1}
                step={0.05} unit="" onChange={confidence => onChange({confidence})}/>}/>}
    </>;
}
