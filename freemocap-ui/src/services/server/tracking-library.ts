// The "Tracking downloads" window: the list of the server, and the commands that change it.
import type {OperationData} from '@freemocap/client';
import {read, type PipelineDownload} from './pipeline-setup';
import {serverClient} from './sdk';

export type TrackingLibraryAnswer = OperationData<'get_tracking_library'>;
export type TrackingLibrary = TrackingLibraryAnswer['library'];
export type LibraryPipeline = TrackingLibrary['pipelines'][number];
export type LibraryModel = TrackingLibrary['models'][number];
export type LibraryFile = LibraryModel['files'][number];
export type LibraryProvider = TrackingLibrary['execution_providers'][number];
export type LibrarySource = TrackingLibrary['sources'][number];
export type DeepLabCutProject = OperationData<'inspect_deeplabcut_project'>;
export type RemovalResult = OperationData<'remove_tracking_download'>;

/** What to remove: a pipeline with the models that no other one uses, single model files, an execution provider, or the DeepLabCut converter. */
export type Removal = {pipeline: string} | {files: string[]} | {execution_provider: string} | {deeplabcut_converter: true};

export const requestTrackingLibrary = (signal?: AbortSignal) => read<TrackingLibraryAnswer>(serverClient().responses.get_tracking_library({signal}));

export const downloadSingleFiles = (files: string[]) => read<PipelineDownload>(
    serverClient().responses.download_pipeline_model_files_freemocap_onnx_pipelines_download_model_files_post({body: {files}}));

export const removeDownload = (removal: Removal) => read<RemovalResult>(serverClient().responses.remove_tracking_download({body: removal}));
export const removeAllDownloads = () => read<RemovalResult>(serverClient().responses.remove_all_tracking_downloads());

/** What a DeepLabCut project on the computer of the server holds. An error is a sentence for the user. */
export const inspectProject = (folder: string) => read<DeepLabCutProject>(serverClient().responses.inspect_deeplabcut_project({body: {folder}}));
export const installConverter = () => read<PipelineDownload>(serverClient().responses.install_deeplabcut_converter());
/** The error for a name in use has the `cause` 412: the same request with `replace` then replaces that import. */
export const importProject = (project: {folder: string; name: string; run: string; size: [number, number]; replace: boolean}) => read<PipelineDownload>(
    serverClient().responses.import_deeplabcut_project({body: project}));

/** Ask the online repositories now. The answer says why one of them did not answer. */
export const checkForNew = () => read<{error: string | null}>(serverClient().responses.check_tracking_sources());
export const setSourcesOnline = (enabled: boolean) => read<void>(serverClient().responses.set_tracking_sources_online({body: {enabled}}));
export const addSource = (address: string, experimental: boolean) => read<void>(
    serverClient().responses.add_tracking_source({body: {address, experimental}}));
export const changeSource = (name: string, change: {experimental?: boolean; enabled?: boolean}) => read<void>(
    serverClient().responses.change_tracking_source({path: {name}, body: change}));
export const removeSource = (name: string) => read<void>(serverClient().responses.remove_tracking_source({path: {name}}));
