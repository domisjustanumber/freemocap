// The plugins of FreeMoCap: the list of the server, and the commands that change it (`specs/plugins/`).
import type {OperationData} from '@freemocap/client';
import {read, type PipelineDownload} from './pipeline-setup';
import {serverClient} from './sdk';

export type PluginList = OperationData<'get_plugins'>;
export type Plugin = PluginList['plugins'][number];
export type PluginLaunch = NonNullable<PluginList['launch']>;
export type PluginScreen = NonNullable<PluginLaunch['screen']>;

export const requestPlugins = (signal?: AbortSignal) => read<PluginList>(serverClient().responses.get_plugins({signal}));
export const addPluginSource = (address: string, experimental: boolean) => read<void>(serverClient().responses.add_plugin_source({body: {address, experimental}}));
export const changePluginSource = (name: string, change: {experimental?: boolean; enabled?: boolean}) => read<void>(
    serverClient().responses.change_plugin_source({path: {name}, body: change}));
export const removePluginSource = (name: string) => read<void>(serverClient().responses.remove_plugin_source({path: {name}}));
export const installPlugin = (name: string) => read<PipelineDownload>(serverClient().responses.install_plugin({body: {name}}));
export const removePlugin = (name: string, with_data: boolean) => read<void>(serverClient().responses.remove_plugin({body: {name, with_data}}));
export const launchPlugin = (name: string, allowed: boolean) => read<PluginLaunch>(serverClient().responses.launch_plugin({body: {name, allowed}}));
export const answerPlugin = (screen: number, answers: Record<string, unknown>) => read<void>(serverClient().responses.answer_plugin({body: {screen, answers}}));
export const cancelPlugin = () => read<PluginLaunch | null>(serverClient().responses.cancel_plugin());
export const requestPluginPicture = (number: number) => read<{address: string}>(serverClient().responses.get_plugin_picture({path: {number}}));
