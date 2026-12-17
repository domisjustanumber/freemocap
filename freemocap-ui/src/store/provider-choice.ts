import {createListenerMiddleware, createSlice, type PayloadAction} from '@reduxjs/toolkit';
import type {Certification} from '@freemocap/client';
import {pipelineConfigUpdated} from './slices/realtime/realtime-slice';
import {mocapExecutionProviderChanged} from './slices/mocap/mocap-slice';

/** The setting that a provider choice is for. */
export type ProviderSetting = 'realtime' | 'posthoc';

/**
 * A provider chosen in a drop-down whose install runs: it becomes the choice of its setting when the server shows that
 * install done (ADR-NDV8). `before` is the last pack result before the install, `sawRun` whether the state showed its
 * run, and `from` the value of the setting at the choice. It lives in the store, so closing the dialogs keeps it; it is
 * not saved over an app restart.
 */
export interface PendingProviderChoice {setting: ProviderSetting; key: string; before: string; sawRun: boolean; from: string | null}

/** Where the install stands, from the server's current state only: running, done (the choice applies) or ended any other
 * way, also when the server is gone (the old choice stays). */
export function installOutcome(intent: Pick<PendingProviderChoice, 'key' | 'before' | 'sawRun'>,
    certification: Certification | null): 'running' | 'done' | 'ended' {
    if (!certification) return 'ended';
    const {pack_run: run, last_pack_result: result} = certification;
    if (run?.execution_provider === intent.key) return 'running';
    if (!intent.sawRun && JSON.stringify(result ?? null) === intent.before) return 'running'; // accepted, not yet in a state
    return result?.action === 'install' && result.execution_provider === intent.key && result.result === 'done' ? 'done' : 'ended';
}

export const providerChoiceSlice = createSlice({
    name: 'providerChoice',
    initialState: {pending: null as PendingProviderChoice | null},
    reducers: {
        providerInstallChosen: (state, action: PayloadAction<PendingProviderChoice>) => { state.pending = action.payload; },
        providerInstallSeen: state => { if (state.pending) state.pending.sawRun = true; },
        providerChoiceDropped: state => { state.pending = null; },
    },
});
export const {providerInstallChosen, providerInstallSeen, providerChoiceDropped} = providerChoiceSlice.actions;

interface ChoiceState {
    providerChoice: {pending: PendingProviderChoice | null};
    connection: {certification: Certification | null};
    realtime: {pipelineConfig: {skeleton_inference_node_config: {execution_provider?: string | null; execution_device?: string | null}}};
    mocap: {config: {executionProvider: string | null}};
}

/** The value of the setting now. */
export const settingValue = (state: ChoiceState, setting: ProviderSetting): string | null => setting === 'realtime'
    ? state.realtime.pipelineConfig.skeleton_inference_node_config.execution_provider ?? null
    : state.mocap.config.executionProvider;

export const providerChoiceListenerMiddleware = createListenerMiddleware();

// After each action: a choice in that setting by the person drops the pending choice; the install done applies it;
// a cancel, a failure or a lost server drops it.
providerChoiceListenerMiddleware.startListening({
    predicate: (_, state) => (state as ChoiceState).providerChoice.pending !== null,
    effect: (_, api) => {
        const state = api.getState() as ChoiceState;
        const pending = state.providerChoice.pending!;
        if (settingValue(state, pending.setting) !== pending.from) return void api.dispatch(providerChoiceDropped());
        const outcome = installOutcome(pending, state.connection.certification);
        if (outcome === 'running') {
            if (!pending.sawRun && state.connection.certification?.pack_run?.execution_provider === pending.key) {
                api.dispatch(providerInstallSeen());
            }
            return;
        }
        api.dispatch(providerChoiceDropped());
        if (outcome !== 'done') return;
        // The choice applies at the next start: a running real-time pipeline is not restarted.
        if (pending.setting === 'posthoc') return void api.dispatch(mocapExecutionProviderChanged(pending.key));
        const config = (api.getState() as unknown as {realtime: {pipelineConfig: Parameters<typeof pipelineConfigUpdated>[0]}})
            .realtime.pipelineConfig;
        api.dispatch(pipelineConfigUpdated({...config, skeleton_inference_node_config: {
            ...config.skeleton_inference_node_config, execution_provider: pending.key, execution_device: null}}));
    },
});
