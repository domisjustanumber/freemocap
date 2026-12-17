import {useEffect, useMemo, useState, useSyncExternalStore} from 'react';
import {ButtonSm, Checkbox} from '@skellycam/style';
import type {Certification, ModelDownload} from '@freemocap/client';
import {CERTIFICATION_TEXT, megabytes, reportingOn} from '@skellycam/certify';
import {useAppSelector} from '@/store';
import {serverUrls} from '@/services';
import {
    endedText, isActive, jobText, MODEL_FILES_TEXT, ModelFilesControl, type ModelFilesPlan, type ModelFilesView,
} from '@/services/server/model-files';
import {ModelFilesConsent, type RowStatus, sizeOrStatus} from '@/components/mocap-setup/model-files-note';
import TrackerSettingsDialog from '@/components/mocap-setup/tracker-settings-dialog';
import {useProviderCatalog} from '@/hooks/useProviderCatalog';
import {isExperimental, needsDownload} from '@/services/server/execution-providers';
import {EP_PACK_TEXT, packProgressText, packResultText, requestEpPack, requestEpPackCancel} from '@/services/server/ep-packs';
import type {RtmPosePipeline} from '@/store/slices/mocap';
import type {ExecutionProviderOffer, ExecutionProviderOption} from '@/types/execution-provider';

/** Every text of the "Download components" dialog (owner, 2026-12-17). */
export const COMPONENTS_TEXT = {
    title: 'Download components',
    intro: 'FreeMoCap needs these files to find people in the images. Download them before you record.',
    experimental: 'This provider is experimental. It may not work reliably on this system. If you have problems, choose Auto or CPU.',
    includesDecoder: 'includes the GPU JPEG decoder',
    skip: 'Skip',
    cancel: 'Cancel',
    close: 'Close',
    download: 'Download',
    // The status texts of the certify tables (@skellycam/certify start-check.ts).
    waiting: 'Waiting',
    starting: 'Starting',
    done: 'Done',
    failed: 'Failed',
    cancelled: 'Cancelled',
    cancelDownload: 'Cancel download',
    continue: CERTIFICATION_TEXT.continue,
    providerDone: (label: string) => `${label} installed`,
} as const;

/** The detection pipeline that a new install uses. */
export const FIRST_PIPELINE: RtmPosePipeline = 'default';

/**
 * The EP that the dialog offers to download: the one chosen in a drop-down (`key`), or with no key the pack of the first
 * `add-pack` offer of skellytracker's Auto recommendation. Only an EP that needs a download; never an experimental EP
 * that the recommendation offers.
 */
export function offeredProvider(providers: readonly ExecutionProviderOption[], offers: readonly ExecutionProviderOffer[],
    key?: string | null): ExecutionProviderOption | undefined {
    if (key) return providers.find(provider => provider.key === key && needsDownload(provider));
    const offer = offers.find(item => item.kind === 'add-pack' && item.ep_key);
    const row = providers.find(provider => provider.key === offer?.ep_key);
    return row && needsDownload(row) && !isExperimental(row) ? row : undefined;
}

/** The pack of the EP as one row: its name, the component that comes with it, its licence and its download size. */
export const providerRow = (provider: ExecutionProviderOption) => ({
    label: provider.label,
    includes: provider.jpeg_decoder && provider.jpeg_decoder !== 'installed' ? COMPONENTS_TEXT.includesDecoder : null,
    licence: provider.licences?.[0] ?? null,
    bytes: provider.download_bytes ?? 0,
});

/** The table as it was when "Download" started it: its rows stay in place while the server's state gives their status. */
export interface StartedDownloads {
    plan: ModelFilesPlan;
    ticked: readonly string[];
    provider: ExecutionProviderOption | null;
    providerTicked: boolean;
}

export interface ComponentDownloads {
    view: ModelFilesView;
    job: ModelDownload | null;
    pipeline: RtmPosePipeline;
    provider: ExecutionProviderOption | undefined;
    /** The EP that this dialog offers or offered: only its install result shows here. */
    shownKey: string | null;
    providerTicked: boolean;
    /** The table of this window's "Download" on this server; null before it. */
    started: StartedDownloads | null;
    certification: Certification | null;
    /** The server's refusal of this window's provider install; the answer to that request only. */
    refusal: string | null;
    /** Model files of the pipeline are absent (the plan lists them). */
    filesAbsent: boolean;
    /** Model files were part of this dialog: absent, or a download ran, while it was open. */
    hadFiles: boolean;
    /** Something to download, a download that runs, or how one ended: the section has content. */
    shows: boolean;
    toggleFile: (name: string) => void;
    toggleProvider: () => void;
    /** Starts the download of each ticked item. Resolves true when the provider install was accepted. */
    download: () => Promise<boolean>;
    cancelFiles: () => void;
    cancelProvider: () => void;
}

/** A plan with no file: the table then holds only the EP pack. */
const noFiles = (pipeline: RtmPosePipeline): ModelFilesPlan =>
    ({rtmpose_pipeline: pipeline, files: [], total_bytes: 0, hosts: [], no_address: [], complete: true});

/** The ticked names that the plan read last still lists as absent. */
const absentTicked = (view: ModelFilesView, ticked: readonly string[]) =>
    ticked.filter(name => view.plan?.files.some(file => file.name === name));

const WAITING: RowStatus = {kind: 'waiting', text: COMPONENTS_TEXT.waiting};
const DONE: RowStatus = {kind: 'done', text: COMPONENTS_TEXT.done};
const percent = (fraction: number) => `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`;

/**
 * The status of a ticked model file row after "Download", from the server's job only. skellytracker downloads the
 * ticked files one after the other in the order of the plan, and the job names its current file, so a row before it
 * is done, the current one shows its percentage and a row after it waits. After a failure or a cancel, a file that the
 * plan read since no longer lists is on this system. Undefined: no "Download" yet, or an unticked row.
 */
export function fileStatus(name: string, {started, job, pipeline, view}: ComponentDownloads): RowStatus | undefined {
    if (!started?.ticked.includes(name)) return undefined;
    if (!job || job.rtmpose_pipeline !== pipeline) return WAITING;
    if (!isActive(job)) {
        if (job.state === 'done' || (view.plan && !view.plan.files.some(file => file.name === name))) return DONE;
        return job.state === 'failed' ? {kind: 'failed', text: COMPONENTS_TEXT.failed} : {kind: 'cancelled', text: COMPONENTS_TEXT.cancelled};
    }
    const order = started.plan.files.filter(file => started.ticked.includes(file.name));
    const at = order.findIndex(file => file.filename === job.current_file);
    const index = order.findIndex(file => file.name === name);
    if (at < 0 || index > at) return WAITING;
    if (index < at) return DONE;
    if (job.state === 'cancelling') return {kind: 'running', text: MODEL_FILES_TEXT.cancelling};
    // The job's bytes count only the files of the job: the absent ones before the current file.
    const before = order.slice(0, at).filter(file => absentTicked(view, [file.name]).length)
        .reduce((sum, file) => sum + (file.bytes ?? 0), 0);
    const bytes = order[at].bytes;
    return {kind: 'running', text: bytes ? percent(((job.bytes_done ?? 0) - before) / bytes) : COMPONENTS_TEXT.starting};
}

/** The status of the ticked EP pack row after "Download", from `pack_run` and `last_pack_result` only. */
export function providerStatus({started, certification}: ComponentDownloads): RowStatus | undefined {
    const key = started?.providerTicked ? started.provider?.key : undefined;
    if (!key) return undefined;
    const run = certification?.pack_run;
    const result = certification?.last_pack_result;
    if (run?.execution_provider === key) return {kind: 'running', text: run.fraction == null ? COMPONENTS_TEXT.starting : percent(run.fraction)};
    if (result?.action !== 'install' || result.execution_provider !== key) return WAITING;
    return result.result === 'done' ? DONE
        : result.result === 'cancelled' ? {kind: 'cancelled', text: COMPONENTS_TEXT.cancelled} : {kind: 'failed', text: COMPONENTS_TEXT.failed};
}

/** Each ticked item of the started table is done: the footer then has the teal "Continue". */
export function allDone(downloads: ComponentDownloads): boolean {
    const {started} = downloads;
    if (!started) return false;
    const statuses = [...started.ticked.map(name => fileStatus(name, downloads)), providerStatus(downloads)]
        .filter((status): status is RowStatus => status !== undefined);
    return statuses.length > 0 && statuses.every(status => status.kind === 'done');
}

/**
 * The plan of the absent model files of a pipeline and the EP pack offer, with one start for both. It reads the plan
 * when it opens, on a new server, and when a model download ends; the EPs come from the server's EP list. The jobs'
 * progress and ends come from the server's state only (`model_download`, `certification.pack_run` and
 * `certification.last_pack_result`). `enabled` false reads nothing.
 */
export function useComponentDownloads(pipeline: RtmPosePipeline, providerKey: string | null = null, enabled = true): ComponentDownloads {
    const {isConnected, serverPid, modelDownload: job, certification} = useAppSelector(state => state.connection);
    const endpoint = serverUrls.getHttpUrl();
    const serverKey = `${endpoint}:${serverPid}:${isConnected}`;
    const control = useMemo(() => new ModelFilesControl(), []);
    const view = useSyncExternalStore(control.subscribe, control.snapshot, control.snapshot);
    const {catalog} = useProviderCatalog();
    const ended = job && !isActive(job) ? JSON.stringify(job) : '';
    useEffect(() => {
        if (enabled && isConnected) void control.read(endpoint, serverKey, pipeline, true);
    }, [control, endpoint, serverKey, isConnected, pipeline, ended, enabled]);
    const [providerTicked, setProviderTicked] = useState(true);
    const [refusal, setRefusal] = useState<{server: string; text: string} | null>(null);
    const [startedOn, setStarted] = useState<StartedDownloads & {server: string} | null>(null);
    const started = startedOn?.server === serverKey ? startedOn : null;
    const provider = enabled && isConnected ? offeredProvider(catalog.providers, catalog.autoOffers, providerKey) : undefined;
    const run = certification?.pack_run ?? null;
    const result = certification?.last_pack_result ?? null;
    const filesAbsent = Boolean(view.plan && !view.plan.complete && view.plan.files.length);
    // The offered EP leaves the offer once it is installed; its result still belongs to this dialog.
    const [offeredKey, setOfferedKey] = useState<string | null>(null);
    useEffect(() => { if (provider) setOfferedKey(provider.key); }, [provider]);
    const shown = providerKey ?? provider?.key ?? offeredKey;
    const [hadFiles, setHadFiles] = useState(false);
    useEffect(() => { if (filesAbsent || isActive(job)) setHadFiles(true); }, [filesAbsent, job]);
    const shows = enabled && isConnected && (filesAbsent || Boolean(provider) || isActive(job) || Boolean(view.error) || Boolean(started)
        || Boolean(run && run.execution_provider === shown) || job?.state === 'done' && job.rtmpose_pipeline === pipeline);
    return {
        view, job, pipeline, provider, shownKey: shown, providerTicked, started, certification,
        refusal: refusal?.server === serverKey ? refusal.text : null,
        filesAbsent, hadFiles, shows,
        toggleFile: name => control.toggle(name),
        toggleProvider: () => setProviderTicked(ticked => !ticked),
        download: async () => {
            setRefusal(null);
            // A second "Download" (after a failure) starts the same ticked items again in the same rows.
            const plan = filesAbsent && !isActive(job) && view.plan ? view.plan : noFiles(pipeline);
            const table = started ?? {plan, ticked: absentTicked({plan}, view.ticked ?? []), provider: provider ?? null, providerTicked};
            setStarted({...table, server: serverKey});
            const names = filesAbsent && !isActive(job) ? absentTicked(view, table.ticked) : [];
            const files = names.length ? control.accept(names) : Promise.resolve();
            const install = provider && table.providerTicked
                ? requestEpPack(endpoint, 'install', provider.key, fetch, isExperimental(provider))
                    .catch(error => String(error))
                : Promise.resolve(undefined);
            const [, text] = await Promise.all([files, install]);
            if (text) setRefusal({server: serverKey, text: EP_PACK_TEXT.couldNotStart('install') + text});
            return text === null;
        },
        cancelFiles: () => control.cancel(),
        cancelProvider: () => requestEpPackCancel(endpoint).catch(error => console.warn('Could not cancel the install:', error)),
    };
}


const action = (text: string, onClick: () => void) => <ButtonSm text={text} className="setting-action-button" onClick={onClick}/>;

/** The cancel of each running job of this window's "Download", for the button line under the table: the body keeps
 * its height, so the rows do not move. */
function CancelButtons({downloads: {started, job, pipeline, certification, cancelFiles, cancelProvider}}: {downloads: ComponentDownloads}) {
    const run = certification?.pack_run;
    return started && <>
        {job?.state === 'running' && job.rtmpose_pipeline === pipeline
            && <ButtonSm text={COMPONENTS_TEXT.cancelDownload} buttonType="secondary" onClick={cancelFiles}/>}
        {run?.action === 'install' && run.execution_provider === started.provider?.key
            && <ButtonSm text={EP_PACK_TEXT.cancel} buttonType="secondary" onClick={cancelProvider}/>}
    </>;
}

/** The body: the experimental warning, the absent files and the EP pack with a tick box each. After "Download" the
 * rows stay in place and the last column shows each ticked row's status (as the certify tables do); the cancel of each
 * running job is in the button line (`CancelButtons`), and each end that is not done shows under the table. Before a "Download" of this window
 * (a job that another window started) each running job shows as a line with its cancel. The buttons never change
 * label or disable. */
export function ComponentDownloadsBody({downloads, labelOf}: {downloads: ComponentDownloads; labelOf: (key: string) => string}) {
    const {view, job, pipeline, provider, shownKey, providerTicked, started, certification, refusal, filesAbsent, hadFiles} = downloads;
    const run = certification?.pack_run ?? null;
    const result = certification?.last_pack_result ?? null;
    const files = isActive(job) ? null : endedText(job, pipeline);
    const live = provider && !run ? provider : null;
    const table: StartedDownloads | null = started ?? ((filesAbsent && view.ticked && !isActive(job)) || live
        ? {plan: filesAbsent && !isActive(job) && view.plan ? view.plan : noFiles(pipeline), ticked: view.ticked ?? [], provider: live, providerTicked}
        : null);
    const row = table?.provider ? providerRow(table.provider) : null;
    const shownProvider = started?.provider ?? provider;
    return <div className="flex flex-col gap-2">
        {shownProvider && isExperimental(shownProvider) && <p className="text sm text-warning" role="note">{COMPONENTS_TEXT.experimental}</p>}
        {table && table.plan.files.length > 0 && <p className="text sm text-white">{COMPONENTS_TEXT.intro}</p>}
        {table && <ModelFilesConsent plan={table.plan} ticked={table.ticked} onToggle={downloads.toggleFile}
            status={started ? name => fileStatus(name, downloads) : undefined}
            extra={row ? {bytes: table.providerTicked ? row.bytes : 0, row: <tr>
                <td><span className="model-files-name">
                    <Checkbox className="pl-0" label={row.label} checked={table.providerTicked} disabled={Boolean(started)}
                              onChange={downloads.toggleProvider}/>
                    {row.includes && <span className="text md text-gray">{row.includes}</span>}</span></td>
                <td className="text-gray text-nowrap">{row.licence
                    ? <a href={row.licence.url} target="_blank" rel="noopener noreferrer">{row.licence.name}</a> : MODEL_FILES_TEXT.notKnown}</td>
                {sizeOrStatus(megabytes(row.bytes), providerStatus(downloads))}
            </tr>} : undefined}/>}
        {!started && isActive(job) && <div className="settings-note settings-note-dismissable" role="status">
            <span>{jobText(job!)}</span>
            {job!.state === 'running' && action(MODEL_FILES_TEXT.cancel, downloads.cancelFiles)}
        </div>}
        {!started && run && <div className="settings-note settings-note-dismissable" role="status">
            <span>{packProgressText(run, labelOf(run.execution_provider))}</span>
            {run.action === 'install' && action(EP_PACK_TEXT.cancel, downloads.cancelProvider)}
        </div>}
        {!started && hadFiles && job?.state === 'done' && job.rtmpose_pipeline === pipeline && !filesAbsent
            && <p className="settings-note" role="status">{MODEL_FILES_TEXT.present}</p>}
        {files && <p className={`settings-note${job?.state === 'failed' ? ' settings-note-error' : ''}`} role="status">{files}</p>}
        {!run && result && result.action === 'install' && result.execution_provider === shownKey && !(started && result.result === 'done') && <p
            className={`settings-note${result.result === 'done' ? '' : ' settings-note-error'}`} role="status">
            {packResultText(result, labelOf(result.execution_provider), false)}</p>}
        {view.error && <p className="settings-note settings-note-error" role="alert">{view.error}</p>}
        {refusal && <p className="settings-note settings-note-error" role="alert">{refusal}</p>}
    </div>;
}

/** Whether a "Download" has anything to start: after a "Download", only a ticked item that is still absent (a retry).
 * An EP whose install the server shows done waits for the EP list read again, not for a second install. */
const hasTicked = ({filesAbsent, view, provider, providerTicked, started, job, certification}: ComponentDownloads) => {
    const installed = certification?.last_pack_result;
    return (filesAbsent && !isActive(job) && absentTicked(view, started?.ticked ?? view.ticked ?? []).length > 0)
        || (Boolean(provider) && (started?.providerTicked ?? providerTicked) && !certification?.pack_run
            && !(installed?.action === 'install' && installed.execution_provider === provider?.key && installed.result === 'done'));
};

/**
 * The "Download components" dialog: at a start with certify off, or for an EP chosen in a drop-down. "Skip" (or "Close"
 * when nothing is left to start) at the left of "Download". The person can close it while a download runs. When each
 * ticked item is done, the one button is the teal "Continue", which closes it.
 */
export function ComponentDownloadsDialog({downloads, labelOf, onClose, onStarted, skip = COMPONENTS_TEXT.skip}: {
    downloads: ComponentDownloads; labelOf: (key: string) => string; onClose: () => void; onStarted?: () => void;
    /** The text of the button that closes the dialog with nothing started: "Skip" at a start, "Cancel" for a choice. */
    skip?: string;
}) {
    const pending = hasTicked(downloads);
    return <TrackerSettingsDialog compact title={COMPONENTS_TEXT.title} onClose={onClose} footer={<>
        <CancelButtons downloads={downloads}/>
        {!pending && allDone(downloads)
            ? <ButtonSm text={COMPONENTS_TEXT.continue} textColor="text-white" className="primary accent" onClick={onClose}/>
            : <ButtonSm text={pending ? skip : COMPONENTS_TEXT.close} buttonType="secondary" onClick={onClose}/>}
        {pending && <ButtonSm text={COMPONENTS_TEXT.download} textColor="text-white" className="primary accent"
            onClick={() => void downloads.download().then(accepted => accepted && onStarted?.())}/>}
    </>}>
        <ComponentDownloadsBody downloads={downloads} labelOf={labelOf}/>
    </TrackerSettingsDialog>;
}

/** The same content in the Certification dialog with certify on, above the start check, with its own "Download". */
export function ComponentDownloadsSection({downloads, labelOf}: {downloads: ComponentDownloads; labelOf: (key: string) => string}) {
    return <div className="flex flex-col gap-2 bg-secondary p-2 br-1">
        <ComponentDownloadsBody downloads={downloads} labelOf={labelOf}/>
        {(downloads.started || hasTicked(downloads)) && <span className="flex flex-row gap-2 flex-end">
            <CancelButtons downloads={downloads}/>
            {hasTicked(downloads)
                && <ButtonSm text={COMPONENTS_TEXT.download} textColor="text-white" className="primary accent" onClick={() => void downloads.download()}/>}
        </span>}
    </div>;
}

const SESSION_KEY = 'freemocap.componentsOffered';

/**
 * Certify off: the dialog opens by itself once per app session, at a start when model files of the default pipeline
 * are absent. A missing EP alone never opens it. `onOpenChange` lets the welcome pop-up wait until it is closed.
 */
export function FirstStartDownloads({onOpenChange}: {onOpenChange: (open: boolean) => void}) {
    const certification = useAppSelector(state => state.connection.certification);
    // Before the first state nothing is known: certify on shows the same content in its own dialog.
    const certifyOff = certification !== null && !reportingOn(certification);
    const downloads = useComponentDownloads(FIRST_PIPELINE, null, certifyOff);
    const {catalog} = useProviderCatalog();
    const [open, setOpen] = useState(false);
    useEffect(() => {
        if (!certifyOff || !downloads.filesAbsent || sessionStorage.getItem(SESSION_KEY) !== null) return;
        sessionStorage.setItem(SESSION_KEY, 'true');
        setOpen(true);
    }, [certifyOff, downloads.filesAbsent]);
    useEffect(() => onOpenChange(open), [open, onOpenChange]);
    if (!open || !certifyOff) return null;
    const labelOf = (key: string) => catalog.providers.find(provider => provider.key === key)?.label ?? key;
    return <ComponentDownloadsDialog downloads={downloads} labelOf={labelOf} onClose={() => setOpen(false)}/>;
}
