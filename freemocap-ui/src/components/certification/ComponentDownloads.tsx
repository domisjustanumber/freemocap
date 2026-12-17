import {useEffect, useMemo, useState, useSyncExternalStore} from 'react';
import {ButtonSm, Checkbox} from '@skellycam/style';
import type {Certification, ModelDownload} from '@freemocap/client';
import {megabytes, reportingOn} from '@skellycam/certify';
import {useAppSelector} from '@/store';
import {serverUrls} from '@/services';
import {endedText, isActive, jobText, MODEL_FILES_TEXT, ModelFilesControl, type ModelFilesView} from '@/services/server/model-files';
import {ModelFilesConsent} from '@/components/mocap-setup/model-files-note';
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

export interface ComponentDownloads {
    view: ModelFilesView;
    job: ModelDownload | null;
    pipeline: RtmPosePipeline;
    provider: ExecutionProviderOption | undefined;
    /** The EP that this dialog offers or offered: only its install result shows here. */
    shownKey: string | null;
    providerTicked: boolean;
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
    const shows = enabled && isConnected && (filesAbsent || Boolean(provider) || isActive(job) || Boolean(view.error)
        || Boolean(run && run.execution_provider === shown) || job?.state === 'done' && job.rtmpose_pipeline === pipeline);
    return {
        view, job, pipeline, provider, shownKey: shown, providerTicked, certification,
        refusal: refusal?.server === serverKey ? refusal.text : null,
        filesAbsent, hadFiles, shows,
        toggleFile: name => control.toggle(name),
        toggleProvider: () => setProviderTicked(ticked => !ticked),
        download: async () => {
            setRefusal(null);
            const files = filesAbsent && view.ticked?.length ? control.accept() : Promise.resolve();
            const install = provider && providerTicked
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

/** A plan with no file: the table then holds only the EP pack. */
const noFiles = (pipeline: RtmPosePipeline) =>
    ({rtmpose_pipeline: pipeline, files: [], total_bytes: 0, hosts: [], no_address: [], complete: true});

const action = (text: string, onClick: () => void) => <ButtonSm text={text} className="setting-action-button" onClick={onClick}/>;

/** The body: the experimental warning, the absent files and the EP pack with a tick box each, then each running job
 * with its cancel and each end that is not done. The buttons never change label or disable. */
export function ComponentDownloadsBody({downloads, labelOf}: {downloads: ComponentDownloads; labelOf: (key: string) => string}) {
    const {view, job, pipeline, provider, shownKey, providerTicked, certification, refusal, filesAbsent, hadFiles} = downloads;
    const run = certification?.pack_run ?? null;
    const result = certification?.last_pack_result ?? null;
    const files = isActive(job) ? null : endedText(job, pipeline);
    const row = provider && !run ? providerRow(provider) : null;
    const consent = (filesAbsent && view.ticked && !isActive(job)) || row;
    return <div className="flex flex-col gap-2">
        {provider && isExperimental(provider) && <p className="text sm text-warning" role="note">{COMPONENTS_TEXT.experimental}</p>}
        {filesAbsent && !isActive(job) && <p className="text sm text-white">{COMPONENTS_TEXT.intro}</p>}
        {consent && <ModelFilesConsent plan={filesAbsent && !isActive(job) && view.plan ? view.plan : noFiles(pipeline)}
            ticked={view.ticked ?? []} onToggle={downloads.toggleFile}
            extra={row ? {bytes: providerTicked ? row.bytes : 0, row: <tr>
                <td><span className="model-files-name">
                    <Checkbox className="pl-0" label={row.label} checked={providerTicked} onChange={downloads.toggleProvider}/>
                    {row.includes && <span className="text md text-gray">{row.includes}</span>}</span></td>
                <td className="text-gray text-nowrap">{row.licence
                    ? <a href={row.licence.url} target="_blank" rel="noopener noreferrer">{row.licence.name}</a> : MODEL_FILES_TEXT.notKnown}</td>
                <td className="num text-gray">{megabytes(row.bytes)}</td>
            </tr>} : undefined}/>}
        {isActive(job) && <div className="settings-note settings-note-dismissable" role="status">
            <span>{jobText(job!)}</span>
            {job!.state === 'running' && action(MODEL_FILES_TEXT.cancel, downloads.cancelFiles)}
        </div>}
        {run && <div className="settings-note settings-note-dismissable" role="status">
            <span>{packProgressText(run, labelOf(run.execution_provider))}</span>
            {run.action === 'install' && action(EP_PACK_TEXT.cancel, downloads.cancelProvider)}
        </div>}
        {hadFiles && job?.state === 'done' && job.rtmpose_pipeline === pipeline && !filesAbsent
            && <p className="settings-note" role="status">{MODEL_FILES_TEXT.present}</p>}
        {files && <p className={`settings-note${job?.state === 'failed' ? ' settings-note-error' : ''}`} role="status">{files}</p>}
        {!run && result && result.action === 'install' && result.execution_provider === shownKey && <p
            className={`settings-note${result.result === 'done' ? '' : ' settings-note-error'}`} role="status">
            {packResultText(result, labelOf(result.execution_provider), false)}</p>}
        {view.error && <p className="settings-note settings-note-error" role="alert">{view.error}</p>}
        {refusal && <p className="settings-note settings-note-error" role="alert">{refusal}</p>}
    </div>;
}

/** Whether a "Download" has anything to start. */
const hasTicked = ({filesAbsent, view, provider, providerTicked, job, certification}: ComponentDownloads) =>
    (filesAbsent && !isActive(job) && Boolean(view.ticked?.length)) || (Boolean(provider) && providerTicked && !certification?.pack_run);

/**
 * The "Download components" dialog: at a start with certify off, or for an EP chosen in a drop-down. "Skip" (or "Close"
 * when nothing is left to start) at the left of "Download". The person can close it while a download runs.
 */
export function ComponentDownloadsDialog({downloads, labelOf, onClose, onStarted, skip = COMPONENTS_TEXT.skip}: {
    downloads: ComponentDownloads; labelOf: (key: string) => string; onClose: () => void; onStarted?: () => void;
    /** The text of the button that closes the dialog with nothing started: "Skip" at a start, "Cancel" for a choice. */
    skip?: string;
}) {
    const pending = hasTicked(downloads);
    return <TrackerSettingsDialog compact title={COMPONENTS_TEXT.title} onClose={onClose} footer={<>
        <ButtonSm text={pending ? skip : COMPONENTS_TEXT.close} buttonType="secondary" onClick={onClose}/>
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
        {hasTicked(downloads) && <span className="flex flex-row flex-end">
            <ButtonSm text={COMPONENTS_TEXT.download} textColor="text-white" className="primary accent" onClick={() => void downloads.download()}/>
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
