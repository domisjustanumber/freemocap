// The provider chosen for an install becomes the choice of its setting when the server shows the install done, also
// when the dialogs closed (ADR-NDV8). A cancel, a failure, a lost server or a choice by the person in that setting in
// the meantime drops it.
import assert from 'node:assert/strict';
import {test} from 'node:test';
// The store import follows the application entry order, as the slices' imports expect.
import {store} from '@/store';
import {serverDisconnected, serverStateReceived} from '@/store/slices/connection/connection-slice';
import {mocapExecutionProviderChanged} from '@/store/slices/mocap/mocap-slice';
import {pipelineConfigUpdated} from '@/store/slices/realtime/realtime-slice';
import {providerChoiceDropped, providerInstallChosen, settingValue, type ProviderSetting} from './provider-choice';

const state = (certification: object) => store.dispatch(serverStateReceived({server_pid: 7, state: {camera_groups: {},
    realtime_pipelines: [], certification: {host: {name: 'h', os: 'o'}, items: [], gpu_held_by: [], pending_reports: [],
        ...certification}}} as never));
const value = (setting: ProviderSetting) => settingValue(store.getState() as never, setting);
const setValue = (setting: ProviderSetting, key: string | null) => {
    if (setting === 'posthoc') return store.dispatch(mocapExecutionProviderChanged(key));
    const config = store.getState().realtime.pipelineConfig;
    store.dispatch(pipelineConfigUpdated({...config, skeleton_inference_node_config: {...config.skeleton_inference_node_config,
        execution_provider: key}}));
};
const choose = (setting: ProviderSetting) => {
    store.dispatch(providerChoiceDropped());
    setValue(setting, null);
    state({});
    store.dispatch(providerInstallChosen({setting, key: 'pack-ep', from: null, before: 'null', sawRun: false}));
};
const run = {pack_run: {action: 'install', execution_provider: 'pack-ep'}};
const ended = (result: string) => ({last_pack_result: {action: 'install', execution_provider: 'pack-ep', result}});

for (const setting of ['realtime', 'posthoc'] as const) {
    test(`${setting}: the install done applies the choice, with no dialog open`, () => {
        choose(setting);
        state(run);
        assert.equal(value(setting), null, 'not before the install ends');
        state(ended('done'));
        assert.equal(value(setting), 'pack-ep');
        assert.equal(store.getState().providerChoice.pending, null);
    });

    test(`${setting}: a choice by the person during the install wins`, () => {
        choose(setting);
        state(run);
        setValue(setting, 'cpu');
        state(ended('done'));
        assert.equal(value(setting), 'cpu');
    });

    test(`${setting}: a cancel, a failure or a lost server keeps the old choice`, () => {
        for (const end of [() => state(ended('cancelled')), () => state(ended('failed')), () => store.dispatch(serverDisconnected())]) {
            choose(setting);
            state(run);
            end();
            assert.equal(store.getState().providerChoice.pending, null);
            state(ended('done'));
            assert.equal(value(setting), null);
        }
    });
}
