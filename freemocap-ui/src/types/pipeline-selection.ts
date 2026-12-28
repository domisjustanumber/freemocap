/** The choice of a SkellyTracker pipeline, as the server takes it. `null` in a config selects the legacy tracker. */
export interface PipelineSelection {
    /** The key of a pipeline; null is the default of the server. */
    pipeline: string | null;
    /** The key of an execution provider; null is Auto. */
    execution_provider: string | null;
    /** The key of a GPU; null is Auto. */
    device: string | null;
    /** A precision of the model files, for example fp16; null is Auto. */
    precision: string | null;
    confidence_threshold: number;
}

export const DEFAULT_PIPELINE_SELECTION: PipelineSelection = {
    pipeline: null, execution_provider: null, device: null, precision: null, confidence_threshold: 0.5,
};

/** Only the choice of the user. The server adds the contents of the pipeline that it ran (`used`); sending them
 * back would run them again in place of a new choice, or of a newer version of the file.
 */
export const pipelineChoice = ({pipeline, execution_provider, device, precision, confidence_threshold}: PipelineSelection): PipelineSelection =>
    ({pipeline, execution_provider, device, precision, confidence_threshold});

/** A saved choice. A name from before the server gave the pipelines has no `@`: it returns to the default. */
export const savedPipelineSelection = (saved: PipelineSelection | null): PipelineSelection | null => saved && pipelineChoice({
    ...DEFAULT_PIPELINE_SELECTION, ...saved, pipeline: saved.pipeline?.includes('@') ? saved.pipeline : null,
});

/** One pipeline that the server offers, with its texts. */
export interface TrackingPipeline {
    key: string; name: string; description: string; version: string;
    is_default: boolean; experimental: boolean; made_by_user: boolean;
    /** Why it cannot track; null when it can. */
    problem: string | null;
    /** Why a recording cannot use it; null when it can. */
    recording_problem: string | null;
    needs_download: boolean; needs_execution_provider: boolean;
    /** `dlc` for the points of a DeepLabCut project: their names and number are different in each project. */
    detector_type: string | null;
}

/** The offers in the order of the menu. It is empty until the server has read the pipeline files. */
export type TrackingPipelines = TrackingPipeline[];

/** True for a pipeline of a DeepLabCut project. The application then tracks points of the user and not a person: `detectorType` is `dlc`. */
export const isDlcPipeline = (selection: PipelineSelection | null, pipelines: TrackingPipelines) =>
    selection !== null && findPipeline(selection.pipeline, pipelines)?.detector_type === 'dlc';

/** The detector type beside a new choice of a pipeline. Only `dlc` comes from the pipeline: each other one is the choice of the legacy tracker. */
export const detectorBeside = <Detector extends string>(isDlc: boolean, current: Detector | undefined) =>
    isDlc ? 'dlc' as const : current === undefined || current === 'dlc' ? 'rtmpose' as const : current;

/** DeepLabCut's own limit is lower than that of the pipelines for a person. */
const DLC_CONFIDENCE = 0.4;
/** The choice with another pipeline. The confidence threshold goes to the default when the kind of the points changes. */
export function withPipeline(selection: PipelineSelection, pipeline: string, pipelines: TrackingPipelines): PipelineSelection {
    const next = {...selection, pipeline}, isDlc = isDlcPipeline(next, pipelines);
    return isDlc === isDlcPipeline(selection, pipelines) ? next
        : {...next, confidence_threshold: isDlc ? DLC_CONFIDENCE : DEFAULT_PIPELINE_SELECTION.confidence_threshold};
}

export interface PipelineOption {
    value: string; label: string; needsDownload: boolean; experimental: boolean; madeByUser: boolean;
    /** Why the user cannot choose it. */
    problem: string | null;
}

export const findPipeline = (key: string | null, pipelines: TrackingPipelines) =>
    pipelines.find(pipeline => key === null ? pipeline.is_default : pipeline.key === key);

export const pipelineLabel = (key: string | null, pipelines: TrackingPipelines): string =>
    findPipeline(key, pipelines)?.name ?? key ?? 'default';

export function pipelineOptions(pipelines: TrackingPipelines, selected: string | null, context: 'posthoc' | 'realtime'): PipelineOption[] {
    const options = pipelines.map(pipeline => ({
        value: pipeline.key, label: pipeline.name, needsDownload: pipeline.needs_download, experimental: pipeline.experimental,
        madeByUser: pipeline.made_by_user, problem: pipeline.problem ?? (context === 'posthoc' ? pipeline.recording_problem : null),
    }));
    // A saved choice stays visible, also when its file is gone: another pipeline would change the results.
    if (selected !== null && pipelines.length && !findPipeline(selected, pipelines)) options.push({
        value: selected, label: `${selected} (not on this computer)`, needsDownload: false, experimental: false, madeByUser: false,
        problem: 'Its file is not on this computer.'});
    return options;
}
