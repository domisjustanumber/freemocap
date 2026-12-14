// Run-wide and per-stage controls of the Mocap processing window, shared by its outline, list and graph.
// Every control reads and writes the processing-stages store, which the processing request is built from.
import {createContext, useContext} from 'react';
import {useAppDispatch, useAppSelector} from '@/store/hooks';
import SettingSelectInput from '@/components/common/settings-layout/setting-select-input';
import SettingToggleSwitch from '@/components/common/settings-layout/setting-toggle-switch';
import {
    choiceKey, choiceSelected, saveModeSelected, stageToggled,
    selectStageChoice, selectStageChoices, selectStageRows, type RunSaveMode,
} from '@/store/slices/processing-stages';
import {exportAfterProcessingUpdated} from '@/store/slices/mocap';
import {useBlender} from '@/hooks/useBlender';
import ButtonSm from '@/components/ui-components/ButtonSm';
import Callout from '@/components/ui-components/Callout';
import Checkbox from '@/components/ui-components/Checkbox';
import {PROCESSING_STAGES, type ResumeStage} from '@/services/recording/posthoc-processing';
import {isSandboxedInstall} from '@/constants/install-kind';

/** Whether the processing inputs are locked: the server reports that a run uses the take (ADR-M90X). */
export const ProcessingInputsLocked = createContext(false);

/** The line that tells why the processing inputs are locked. */
export const RECORDING_IN_USE_TEXT = 'The recording is in use by a run. Its processing settings unlock when the run ends.';

/** The saved run and camera group that later stages read from. */
export function StartFromSelect() {
    const dispatch = useAppDispatch();
    const choices = useAppSelector(selectStageChoices);
    const selected = useAppSelector(state => state.processingStages.choiceKey);
    const locked = useContext(ProcessingInputsLocked);
    return <label className="mp-field">Start from
        <SettingSelectInput label="Starting data" value={selected} disabled={locked || !choices.length}
            options={choices.length ? choices.map(item => ({value: choiceKey(item), label: `Run ${item.run_id}${item.run_id === 0 ? ' · default' : ''} · ${item.sensor_group}`}))
                : [{value: '', label: 'New recording · Run 0'}]}
            onChange={value => dispatch(choiceSelected(value))}/>
    </label>;
}

/** Whether completed work overwrites the selected run or is saved as a new one. */
export function SaveResultsSelect() {
    const dispatch = useAppDispatch();
    const choices = useAppSelector(selectStageChoices);
    const choice = useAppSelector(selectStageChoice);
    const saveMode = useAppSelector(state => state.processingStages.saveMode);
    const locked = useContext(ProcessingInputsLocked);
    return <label className="mp-field">Save results
        <SettingSelectInput label="Save results" value={saveMode} disabled={locked || !choices.length}
            options={[{value: 'overwrite', label: `Overwrite Run ${choice?.run_id ?? 0}`}, {value: 'new_run', label: 'Save as a new run'}]}
            onChange={value => dispatch(saveModeSelected(value as RunSaveMode))}/>
    </label>;
}

/** Saved-stage inspection state: shown only while checking or when it failed. */
export function StageInventoryStatus() {
    const path = useAppSelector(state => state.processingStages.recordingPath);
    const inventory = useAppSelector(state => state.processingStages.inventory);
    const error = useAppSelector(state => state.processingStages.inventoryError);
    if (error) return <span role="alert" className="mp-inventory error">Could not inspect saved stages: {error}</span>;
    if (path && !inventory) return <span role="status" className="mp-inventory">Checking saved stages…</span>;
    return null;
}

export const stageRowIndex = (stage: ResumeStage): number => {
    const index = PROCESSING_STAGES.findIndex(([key]) => key === stage);
    if (index < 0) throw new Error(`Unknown processing stage "${stage}"`);
    return index;
};

/** Runs one processing stage, with the same dependency rules as every other stage control. */
export function StageToggle({stage, title}: {stage: ResumeStage; title: string}) {
    const dispatch = useAppDispatch();
    const rows = useAppSelector(selectStageRows);
    const index = stageRowIndex(stage);
    const row = rows[index];
    const locked = useContext(ProcessingInputsLocked);
    return <Checkbox className="mp-checkbox" inputClassName="mp-stage-toggle" label="" ariaLabel={title} checked={row.runs}
        disabled={locked || !row.canSelect} onChange={event => dispatch(stageToggled({index, checked: event.target.checked}))}/>;
}

/** Where a stage's result comes from this run: computed now, or reused from a saved run. */
export function useStageOutcome(stage: ResumeStage): string {
    const rows = useAppSelector(selectStageRows);
    const choice = useAppSelector(selectStageChoice);
    const row = rows[stageRowIndex(stage)];
    if (row.runs) return row.outcome;
    return row.outcome === 'Reuse saved' ? `from Run ${choice?.run_id ?? 0}` : row.outcome;
}

export function BlenderToggle() {
    const {exportToBlenderEnabled, setExportToBlenderEnabled} = useBlender();
    // The snap and the Flatpak do not export after processing (ADR-VM15).
    if (isSandboxedInstall()) return null;
    return <SettingToggleSwitch label="Export to Blender after processing" isToggled={exportToBlenderEnabled} onToggle={setExportToBlenderEnabled}
        disabled={useContext(ProcessingInputsLocked)}/>;
}

export function ExportsToggle() {
    const dispatch = useAppDispatch();
    const on = useAppSelector(state => state.mocap.config.exportAfterProcessing);
    return <SettingToggleSwitch label="Export files after processing" isToggled={on} onToggle={value => dispatch(exportAfterProcessingUpdated(value))}
        disabled={useContext(ProcessingInputsLocked)}/>;
}

/** Shown when Blender export is on but no Blender was found; processing then skips the Blender step. */
export function BlenderMissingNotice() {
    const {effectiveBlenderExePath, exportToBlenderEnabled, isDetecting, redetectBlender} = useBlender();
    if (effectiveBlenderExePath || !exportToBlenderEnabled || isSandboxedInstall()) return null;
    return <Callout tone="warning" className="mp-blender-missing"
        action={<ButtonSm buttonType="secondary" text={isDetecting ? 'Detecting…' : 'Detect again'} disabled={isDetecting} onClick={redetectBlender}/>}>
        <p>Blender not found. Get it at <a href="https://www.blender.org/download/" target="_blank" rel="noreferrer">blender.org/download</a>.</p>
    </Callout>;
}
