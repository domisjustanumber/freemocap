import {createHttpClient} from '@freemocap/client/http';
import type {components, ModelDownload} from '@freemocap/client';
import {describeError} from '@/store/slices/thunk-helpers';
import type {RtmPosePipeline} from '@/store/slices/mocap';
import {megabytes} from '@skellycam/certify';

export type ModelFilesPlan = components['schemas']['ModelFilesPlan'];
export type {ModelDownload};

/** Every text of the model files of the RTMPose pipeline choice (ADR-4YW3), in one place. */
export const MODEL_FILES_TEXT = {
    absent: 'Model files not on this system',
    present: 'Model files on this system',
    download: 'Download',
    cancel: 'Cancel',
    cancelling: 'Cancelling',
    title: 'Download model files',
    source: (hosts: readonly string[]) => `FreeMoCap downloads these files from ${hosts.join(', ')}. They stay on this system.`,
    total: 'Total',
    size: 'Size',
    status: 'Status',
    notKnown: 'not known',
    // skellytracker's ep_catalog.yaml at 38ccc3d8: `cpu` runs fp32 only; each GPU EP takes fp16 first.
    serves: (precision: string) => precision === 'fp16' ? 'for some GPU providers' : 'for the CPU provider',
    noCpu: 'With these files only, a run on the CPU provider cannot start.',
    noGpu: 'With these files only, a run on a GPU provider cannot start.',
    noAddress: (names: readonly string[]) => `These files have no download address: ${names.join(', ')}`,
    failed: 'Download failed: ',
    diskFull: 'Not enough free disk space for the model files.',
    offline: 'No connection to the download host.',
    cancelled: 'Download cancelled',
    couldNotStart: 'Download could not start: ',
    couldNotRead: 'Could not read the model files: ',
} as const;

const ACTIVE = ['running', 'cancelling'];
export const isActive = (job: ModelDownload | null): boolean => !!job && ACTIVE.includes(job.state);

/** The rows of the dialog: each absent file with its size, source model, licence and what its precision serves. */
export const planRows = (plan: ModelFilesPlan) => plan.files.map(file => ({
    name: file.name, filename: file.filename, model: file.model, licence: file.licence ?? MODEL_FILES_TEXT.notKnown,
    size: file.bytes === null ? MODEL_FILES_TEXT.notKnown : megabytes(file.bytes), serves: MODEL_FILES_TEXT.serves(file.precision),
}));

/** The total size of the ticked files, and of `more` bytes (a ticked EP pack). */
export const tickedTotal = (plan: ModelFilesPlan, ticked: readonly string[], more = 0): string => megabytes(plan.files
    .filter(file => ticked.includes(file.name)).reduce((sum, file) => sum + (file.bytes ?? 0), more));

/** The warnings of the ticked set: an unticked absent file of a precision leaves the providers of that precision unable to start. */
export const tickedWarnings = (plan: ModelFilesPlan, ticked: readonly string[]): string[] => (['fp32', 'fp16'] as const)
    .filter(precision => plan.files.some(file => file.precision === precision && !ticked.includes(file.name)))
    .map(precision => precision === 'fp32' ? MODEL_FILES_TEXT.noCpu : MODEL_FILES_TEXT.noGpu);

/** The running download in words: the file and "done MB of total MB"; "Cancelling" while the server says so. */
export function jobText(job: ModelDownload): string {
    if (job.state === 'cancelling') return MODEL_FILES_TEXT.cancelling;
    const done = megabytes(job.bytes_done);
    return `Downloading${job.current_file ? ` ${job.current_file}` : ''}: ${job.total_bytes === undefined ? done : `${done} of ${megabytes(job.total_bytes)}`}`;
}

/** How the last download of this pipeline ended, when it did not end done; null otherwise. A full disk and no connection
 * read as one plain sentence each; each other failure shows the text of skellytracker. */
export function endedText(job: ModelDownload | null, pipeline: RtmPosePipeline): string | null {
    if (!job || job.rtmpose_pipeline !== pipeline) return null;
    if (job.state === 'failed') return MODEL_FILES_TEXT.failed + (job.error_code === 'disk-full' ? MODEL_FILES_TEXT.diskFull
        : job.error_code === 'offline' ? MODEL_FILES_TEXT.offline : job.error ?? '');
    return job.state === 'cancelled' ? MODEL_FILES_TEXT.cancelled : null;
}

export async function requestModelFilesPlan(baseUrl: string, pipeline: RtmPosePipeline, request: typeof fetch = fetch): Promise<ModelFilesPlan> {
    const response = await createHttpClient({baseUrl, fetch: request}).responses
        .get_model_files_freemocap_onnx_model_files_get({query: {rtmpose_pipeline: pipeline}});
    if (!response.ok) throw new Error(describeError(await response.json().catch(() => null)) || `HTTP ${response.status}`);
    return response.json();
}

/** Start the download of the ticked files. Null when accepted, else the server's reason. */
export async function requestModelDownload(baseUrl: string, pipeline: RtmPosePipeline, files: readonly string[],
    request: typeof fetch = fetch): Promise<string | null> {
    const response = await createHttpClient({baseUrl, fetch: request}).responses
        .start_model_download_freemocap_onnx_model_files_download_post({body: {rtmpose_pipeline: pipeline, files: [...files]}});
    if (response.ok) return null;
    return describeError(await response.json().catch(() => null)) || `HTTP ${response.status}`;
}

export async function requestModelDownloadCancel(baseUrl: string, request: typeof fetch = fetch): Promise<void> {
    const response = await createHttpClient({baseUrl, fetch: request}).responses
        .cancel_model_download_freemocap_onnx_model_files_download_delete({});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
}

/** What this window knows of the model files: the plan it read last, its own last failure and the open dialog. */
export interface ModelFilesView {
    plan?: ModelFilesPlan;
    /** Why this window's last read or start failed: shown beside the row, never a gate of a control. */
    error?: string;
    /** The files ticked in the open dialog; undefined when the dialog is closed. */
    ticked?: readonly string[];
}

const REQUESTS = {plan: requestModelFilesPlan, start: requestModelDownload, cancel: requestModelDownloadCancel};

/**
 * The plan reads and the start of one settings window. Each read and each start takes a new generation: an answer of an
 * older request, or of a server that this window no longer reads, changes nothing. The job state is not here: it comes
 * from `app_state.model_download`.
 */
export class ModelFilesControl {
    private view: ModelFilesView = {};
    private readonly listeners = new Set<() => void>();
    private generation = 0;
    private context = {endpoint: '', server: '', pipeline: 'default' as RtmPosePipeline};

    constructor(private readonly requests = REQUESTS) {}

    subscribe = (listener: () => void) => {
        this.listeners.add(listener);
        return () => {this.listeners.delete(listener);};
    };
    snapshot = (): ModelFilesView => this.view;

    private set(view: ModelFilesView): void {
        this.view = view;
        this.listeners.forEach(listener => listener());
    }

    /** Read a fresh plan: when the row opens, on a new pipeline, server or connection, at the end of a job, and at
     * each "Download" (`open`), which then opens the dialog with every file ticked. `server` names the server identity. */
    async read(endpoint: string, server: string, pipeline: RtmPosePipeline, open = false): Promise<void> {
        const started = ++this.generation;
        const same = server === this.context.server && pipeline === this.context.pipeline;
        this.context = {endpoint, server, pipeline};
        this.set({plan: same ? this.view.plan : undefined});
        try {
            const plan = await this.requests.plan(endpoint, pipeline);
            if (started === this.generation) this.set({plan, ticked: open ? plan.files.map(file => file.name) : undefined});
        } catch (error) {
            if (started === this.generation) this.set({plan: this.view.plan, error: MODEL_FILES_TEXT.couldNotRead + String(error)});
        }
    }

    toggle(name: string): void {
        const ticked = this.view.ticked ?? [];
        this.set({...this.view, ticked: ticked.includes(name) ? ticked.filter(other => other !== name) : [...ticked, name]});
    }

    close(): void {
        this.set({...this.view, ticked: undefined});
    }

    /** Start the download of the ticked files (or of `files`) and close the dialog; a refusal shows beside the row. */
    async accept(files: readonly string[] = this.view.ticked ?? []): Promise<void> {
        const started = ++this.generation, {endpoint, pipeline} = this.context;
        this.set({plan: this.view.plan});
        const refusal = await this.requests.start(endpoint, pipeline, files).catch(error => describeError(error) || String(error));
        if (started === this.generation && refusal) this.set({...this.view, error: MODEL_FILES_TEXT.couldNotStart + refusal});
    }

    cancel(): void {
        this.requests.cancel(this.context.endpoint).catch(error => console.warn('Could not cancel the download:', error));
    }
}
