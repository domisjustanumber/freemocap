import {getDetailedErrorMessage} from '@/store/slices/thunk-helpers';
import type {PipelineSelection} from '@/types/pipeline-selection';
import {serverClient} from './sdk';

export interface PipelineExecutionProvider {
    key: string; label: string; description: string; usable: boolean; experimental: boolean;
    installed: boolean | null; reason: string | null; download_bytes: number;
    /** Why it is stopped after a failure on this computer; null when it is not. */
    stopped: string | null;
    /** It failed a test, and the user allowed it. */
    warning: string | null;
    can_check: boolean;
    licences: {name: string; url: string}[]; devices: {key: string; name: string | null}[];
}

export interface PipelineDownload {
    kind: 'execution_provider' | 'model_files' | 'execution_provider_check' | 'deeplabcut_converter' | 'deeplabcut_import' | 'plugin';
    /** The execution provider or the pipeline: empty for the default one. Null for single model files and the converter.
     * An import has the name that the user gave, and the key of its new pipeline when it is done. */
    name: string | null;
    state: 'running' | 'cancelling' | 'done' | 'cancelled' | 'failed';
    phase: string | null; bytes_done: number; bytes_total: number | null; error: string | null;
    /** The ids of the model files in the list of the "Tracking downloads" window. */
    files: string[];
}

export interface PipelineSetup {
    uses_execution_provider: boolean;
    /** `auto`, then the precisions that each model of the pipeline has. */
    precisions: {key: string; label: string; description: string}[];
    execution_providers: PipelineExecutionProvider[];
    /** What Auto would select if a failure did not stop it, and what it uses in its place. */
    auto_stopped: string | null; auto_instead: string;
    auto: string; auto_install: string | null; auto_note: string | null;
    /** Why the pipeline cannot track, for example an absent file; the server tries again on each request. */
    description_error: string | null;
    missing_files: {filename: string; model: string; bytes: number | null; licence: string | null}[];
    missing_bytes: number | null; missing_hosts: string[];
    download: PipelineDownload | null;
}

export type PipelineCommand = () => Promise<PipelineDownload | null | void>;

const JSON_HEADERS = {'Content-Type': 'application/json'};

export async function read<T>(request: Promise<Response>): Promise<T> {
    const response = await request;
    if (!response.ok) {
        const message = await getDetailedErrorMessage(response);
        // A refusal is a sentence of the server for the user.
        throw new Error([409, 412].includes(response.status) ? message.slice(message.indexOf('\n') + 1) : message, {cause: response.status});
    }
    return response.status === 204 ? undefined as T : await response.json() as T;
}

/** The pipeline, and what decides which precision of its files a run uses. Null is the default, or Auto. */
export type PipelineSetupChoice = Pick<PipelineSelection, 'pipeline' | 'execution_provider' | 'device' | 'precision'>;

export const requestPipelineSetup = ({pipeline, execution_provider, device, precision}: PipelineSetupChoice, signal?: AbortSignal) => read<PipelineSetup>(
    serverClient().responses.get_pipeline_setup_freemocap_onnx_pipelines_setup_get({query: {pipeline, execution_provider, device, precision}, signal}));

export const requestPipelineDownload = (signal?: AbortSignal) => read<PipelineDownload | null>(
    serverClient().responses.get_pipeline_download_freemocap_onnx_pipelines_download_get({signal}));

export const cancelPipelineDownload = () => read<PipelineDownload | null>(
    serverClient().responses.cancel_pipeline_download_freemocap_onnx_pipelines_download_delete());

export const downloadModelFiles = (pipeline: string | null) => read<PipelineDownload>(
    serverClient().responses.download_pipeline_model_files_freemocap_onnx_pipelines_download_model_files_post(
        {headers: JSON_HEADERS, body: {pipeline}}));

export const installExecutionProvider = (key: string) => read<PipelineDownload>(
    serverClient().responses.download_pipeline_execution_provider_freemocap_onnx_pipelines_download_execution_provider_post(
        {headers: JSON_HEADERS, body: {execution_provider: key}}));

/** The user chose an experimental execution provider, or one that failed on this computer before. */
export const allowExecutionProvider = (key: string) => read<void>(
    serverClient().responses.allow_pipeline_execution_provider_freemocap_onnx_pipelines_allow_post(
        {headers: JSON_HEADERS, body: {execution_provider: key}}));

/** Test again an execution provider that failed a test. Its progress is that of a download. */
export const checkExecutionProvider = (key: string) => read<PipelineDownload>(
    serverClient().responses.check_pipeline_execution_provider_freemocap_onnx_pipelines_check_post(
        {headers: JSON_HEADERS, body: {execution_provider: key}}));

/** Stop an execution provider again that the user allowed after a failed test. */
export const stopExecutionProvider = (key: string) => read<void>(
    serverClient().responses.stop_pipeline_execution_provider_freemocap_onnx_pipelines_allow_delete(
        {query: {execution_provider: key}}));

export interface TrackingNoteText {text: string; dismissible: boolean}

/** Why a live run does not use the provider that Auto selects, or a warning about the one in use. */
export const requestTrackingNote = async (signal?: AbortSignal): Promise<TrackingNoteText | null> => {
    const runs = await read<{models: {note?: string | null; note_dismissible?: boolean}[]}[]>(
        serverClient().responses.get_session_providers_freemocap_onnx_session_providers_get({signal}));
    const model = runs.flatMap(run => run.models).find(item => item.note);
    return model ? {text: model.note!, dismissible: model.note_dismissible ?? true} : null;
};

export const isProviderJob = (download: PipelineDownload | null): download is PipelineDownload & {kind: 'execution_provider' | 'execution_provider_check'} =>
    download?.kind === 'execution_provider' || download?.kind === 'execution_provider_check';

export const isDownloading = (download: PipelineDownload | null): download is PipelineDownload =>
    download?.state === 'running' || download?.state === 'cancelling';

export const megabytes = (bytes: number | null): string =>
    bytes === null ? 'size not known' : bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
