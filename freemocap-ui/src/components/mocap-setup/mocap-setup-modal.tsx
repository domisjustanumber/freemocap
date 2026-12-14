import React, {useEffect, useMemo, useState} from "react";
import ButtonSm from "@/components/ui-components/ButtonSm";
import Callout from "@/components/ui-components/Callout";
import Modal from "@/components/ui-components/Modal";
import {useMocap} from "@/hooks/useMocap";
import {useBlender} from "@/hooks/useBlender";
import {useAppSelector} from "@/store/hooks";
import {selectStageChoice, selectStageRows, selectStageSelection} from '@/store/slices/processing-stages';
import {processMocapRecording} from '@/store/slices/mocap/mocap-thunks';
import {selectRecordingHeld} from '@/store/slices/pipelines';
import {PROCESSING_STAGES, type ResumeStage} from '@/services/recording/posthoc-processing';
import {useSavedStageInventory} from '@/hooks/useSavedStageInventory';
import {useProcessingPlan} from '@/hooks/useProcessingPlan';
import {useRecordingCalibrationDefault} from '@/hooks/useRecordingCalibrationDefault';
import ProcessingGraphView, {type GraphFocus} from '@/components/processing-graph/ProcessingGraphView';
import type {LaunchedRun} from '@/components/processing-graph/graph-model';
import {type DraftStage, type NodeId, stageGraph, type StageGraph} from '@/components/processing-graph/stage-graph';
import ProcessingPipelineSelect from './processing-pipeline-select';
import ProcessingOutline from './processing-outline';
import {useSectionList} from './section-list';
import {ProcessingInputsLocked, RECORDING_IN_USE_TEXT, SaveResultsSelect, StageInventoryStatus, StartFromSelect} from './processing-run-controls';
import {type SectionId, useProcessingSections} from './processing-sections';
import './mocap-processing.css';

type MocapMode = "recording" | "playback";

interface MocapSetupModalProps {
    onClose?: () => void;
    mode?: MocapMode;
}

/** Why Process and the inputs are locked while a finished run is shown. */
const SHOWN_RUN_TEXT = 'This window shows a finished run. Click "New draft" to change the settings and process again.';

const RUN_STATUS: Record<LaunchedRun['status'], string> = {queued: 'Queued', running: 'Running', complete: 'Complete', failed: 'Failed', cancelled: 'Cancelled'};

/** The Mocap processing window: the outline on the left, the list or the graph beside it, and Process at the top. */
const MocapSetupModal: React.FC<MocapSetupModalProps> = ({onClose, mode = "playback"}) => {
    useRecordingCalibrationDefault(mode === 'playback');
    const playback = mode === 'playback';
    const {canProcessMocapRecording, isLoading, isRecording, mocapRecordingPath, dispatchProcessMocapRecording, validateDirectory,
        error: processError, clearError} = useMocap();
    const {exportToBlenderEnabled, effectiveBlenderExePath} = useBlender();
    const config = useAppSelector(state => state.mocap.config);
    const stageSelection = useAppSelector(selectStageSelection);
    const stageRows = useAppSelector(selectStageRows);
    const stageChoice = useAppSelector(selectStageChoice);
    const processSelection = stageSelection ?? null;
    const sections = useProcessingSections(mode);
    const [view, setView] = useState<'list' | 'graph'>('graph');
    const graphView = playback && view === 'graph';
    const [focus, setFocus] = useState<GraphFocus | null>(null);
    useSavedStageInventory(playback ? mocapRecordingPath : null);

    const [launchedTaskId, setLaunchedTaskId] = useState<string | null>(null);
    const [launching, setLaunching] = useState(false);
    const pipelines = useAppSelector(state => state.pipelines.activePipelines);
    const launched = launchedTaskId ? pipelines[launchedTaskId] ?? null : null;
    const run = useMemo((): LaunchedRun | null => launched?.plan && launched.taskStatus
        ? {taskId: launched.basePipelineId, status: launched.taskStatus, plan: launched.plan, operations: launched.operations ?? [],
            cameras: Object.values(pipelines)
                .filter(pipeline => pipeline.basePipelineId === launched.basePipelineId && pipeline.cameraId !== null)
                .sort((a, b) => a.cameraId!.localeCompare(b.cameraId!, undefined, {numeric: true}))
                .map(pipeline => ({cameraId: pipeline.cameraId!, fraction: pipeline.progress === null ? null : pipeline.progress / 100, detail: pipeline.detail}))}
        : null, [launched, pipelines]);
    const active = run !== null && ['queued', 'running'].includes(run.status);
    // The server's latest task snapshot lists a run that uses the take: its inputs stay locked until a snapshot does not.
    const held = useAppSelector(selectRecordingHeld(playback ? mocapRecordingPath : null));
    // A shown run is read-only, also when it is finished: only the draft of "New draft" takes changes (ADR-6FB5).
    const locked = run !== null || held;
    const planState = useProcessingPlan(graphView && !launchedTaskId ? mocapRecordingPath : null, processSelection);

    const graph = useMemo((): StageGraph | {error: string} => {
        const stages = Object.fromEntries(PROCESSING_STAGES.map(([stage], index): [ResumeStage, DraftStage] => {
            const row = stageRows[index];
            return [stage, {runs: row.runs, reusedFrom: !row.runs && row.outcome === 'Reuse saved' ? `from Run ${stageChoice?.run_id ?? 0}` : null}];
        })) as Record<ResumeStage, DraftStage>;
        try {
            return stageGraph({stages, blenderOn: exportToBlenderEnabled, blenderFound: Boolean(effectiveBlenderExePath),
                exportsOn: config.exportAfterProcessing, exportChannels: config.exportChannels, plan: run ? null : planState.preview?.plan ?? null, run});
        } catch (reason) {
            return {error: reason instanceof Error ? reason.message : String(reason)};
        }
    }, [stageRows, stageChoice, exportToBlenderEnabled, effectiveBlenderExePath, config.exportAfterProcessing, config.exportChannels, planState.preview, run]);

    const launchProcessing = async (selection: NonNullable<typeof processSelection>): Promise<void> => {
        setLaunching(true);
        setFocus(null);
        // A refusal is in the error of the mocap slice, which the window shows below its head.
        const answer = await dispatchProcessMocapRecording(selection);
        if (processMocapRecording.fulfilled.match(answer)) setLaunchedTaskId(answer.payload.pipeline_id);
        setLaunching(false);
    };

    useEffect(() => {
        if (mocapRecordingPath) validateDirectory(mocapRecordingPath);
    }, [mocapRecordingPath, validateDirectory]);

    const processBlockedReason = useMemo((): string | null => {
        if (held) return RECORDING_IN_USE_TEXT;
        if (run && !active) return SHOWN_RUN_TEXT;
        if (canProcessMocapRecording) return stageSelection ? null : 'Select a stage to process';
        if (isRecording) return "Stop recording before processing";
        if (isLoading) return "Processing already in progress";
        if (!mocapRecordingPath) return "Select a recording folder to process";
        return null;
    }, [held, run, active, canProcessMocapRecording, isRecording, isLoading, mocapRecordingPath, stageSelection]);

    const list = useSectionList(sections, playback);
    const pick = (id: SectionId): void => {
        if (graphView) setFocus({id: id as NodeId, explain: false});
        else list.pick(id);
    };
    const runStates = run && 'nodes' in graph ? Object.fromEntries(graph.nodes.map(node => [node.id, node.state])) as Partial<Record<SectionId, string>> : null;
    const notice = launching ? <p role="status" className="pg-notice">Starting the run…</p>
        : launchedTaskId && !launched ? <p role="status" className="pg-notice">Waiting for the server to report the run…</p>
            : launchedTaskId && !run ? <Callout tone="error" className="mp-graph-notice">The server reported the run without its processing plan.</Callout>
                : planState.failure ? <Callout tone="error" className="mp-graph-notice">Could not build the processing plan: {planState.failure}</Callout>
                    : planState.preview?.errors.length ? <Callout tone="error" className="mp-graph-notice">Process cannot run with these settings: {planState.preview.errors.join(' · ')}</Callout>
                        : null;
    const recordingName = mocapRecordingPath?.split(/[\\/]/).filter(Boolean).pop() ?? '';
    const done = 'nodes' in graph ? graph.nodes.filter(node => node.state === 'complete').length : 0;
    const steps = 'nodes' in graph ? graph.nodes.filter(node => !['not run', 'off', 'skipped', 'reused'].includes(node.state)).length : 0;

    // Escape closes the window when the graph shows no focused stage; the graph handles Escape first. A dialog on top of
    // this one stops its own Escape, so this one stays open.
    return <ProcessingInputsLocked.Provider value={locked}>
        <div className="dialog-events" onKeyDown={event => {if (event.key === 'Escape' && !focus) onClose?.();}}>
        <Modal open label="Mocap processing" onClose={onClose} size="xl" closeOnEscape={false}
            className="mocap-processing" bodyClassName="mocap-processing-body"
            title={<>Mocap processing{recordingName && <span className="mp-recording" title={mocapRecordingPath ?? ''}>{recordingName}</span>}</>}>
            <div className="mp-head">
                {playback && <div role="group" aria-label="View" className="mp-seg">
                    {(['list', 'graph'] as const).map(option => <button key={option} type="button" aria-pressed={view === option}
                        className={view === option ? 'on' : ''} onClick={() => {setView(option); setFocus(null);}}>{option === 'list' ? 'List' : 'Graph'}</button>)}
                </div>}
                {playback && <span className={`chip outline mp-status ${run ? run.status : 'draft'}`}><i/>{run ? `${RUN_STATUS[run.status]} · ${done} of ${steps} done` : 'Draft'}</span>}
                {run && !active && <ButtonSm buttonType="secondary" text="New draft" onClick={() => setLaunchedTaskId(null)}/>}
                {playback && <><StartFromSelect/><SaveResultsSelect/><ProcessingPipelineSelect/><StageInventoryStatus/></>}
                {held && <span role="status" className="mp-inventory">{RECORDING_IN_USE_TEXT}</span>}
                {playback
                    ? <ButtonSm text={active ? 'Processing…' : 'Process Mocap'} textColor="text-white" iconClass="processmocap-icon" buttonType=""
                        className="primary accent mp-process" disabled={!canProcessMocapRecording || !processSelection || launching || locked}
                        onClick={() => {if (processSelection) void launchProcessing(processSelection);}}
                        tooltip tooltipPosition="pos-bottom" tooltipText={processBlockedReason ?? 'Start mocap processing'}/>
                    : <ButtonSm text="Done" textColor="text-white" buttonType="" className="primary accent mp-process" onClick={onClose}/>}
            </div>
            {playback && processError && <Callout tone="error" className="pre-wrap-anywhere" onDismiss={clearError}>{processError}</Callout>}
            <div className="mp-body">
                <ProcessingOutline sections={sections} active={graphView ? focus?.id ?? null : list.active} playback={playback} states={runStates} onPick={pick}/>
                <main className="mp-main">
                    {graphView
                        ? <ProcessingGraphView graph={graph} sections={sections} notice={notice} locked={locked} focus={focus} onFocus={setFocus}/>
                        : list.view}
                </main>
            </div>
        </Modal>
        </div>
    </ProcessingInputsLocked.Provider>;
};

export default MocapSetupModal;
