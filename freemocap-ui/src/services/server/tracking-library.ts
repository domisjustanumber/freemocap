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
export type RemovalResult = OperationData<'remove_tracking_download'>;

/** What to remove: a pipeline with the models that no other one uses, single model files, or an execution provider. */
export type Removal = {pipeline: string} | {files: string[]} | {execution_provider: string};

export const requestTrackingLibrary = (signal?: AbortSignal) => read<TrackingLibraryAnswer>(serverClient().responses.get_tracking_library({signal}));

export const downloadSingleFiles = (files: string[]) => read<PipelineDownload>(
    serverClient().responses.download_pipeline_model_files_freemocap_onnx_pipelines_download_model_files_post({body: {files}}));

export const removeDownload = (removal: Removal) => read<RemovalResult>(serverClient().responses.remove_tracking_download({body: removal}));
export const removeAllDownloads = () => read<RemovalResult>(serverClient().responses.remove_all_tracking_downloads());

/** Ask the online repositories now. The answer says why one of them did not answer. */
export const checkForNew = () => read<{error: string | null}>(serverClient().responses.check_tracking_sources());
export const setSourcesOnline = (enabled: boolean) => read<void>(serverClient().responses.set_tracking_sources_online({body: {enabled}}));
export const addSource = (address: string, experimental: boolean) => read<void>(
    serverClient().responses.add_tracking_source({body: {address, experimental}}));
export const changeSource = (name: string, change: {experimental?: boolean; enabled?: boolean}) => read<void>(
    serverClient().responses.change_tracking_source({path: {name}, body: change}));
export const removeSource = (name: string) => read<void>(serverClient().responses.remove_tracking_source({path: {name}}));
