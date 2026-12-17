import {useEffect, useState} from 'react';
import {ButtonSm, NameDropdownSelector} from '@skellycam/style';
import type {Certification} from '@freemocap/client';
import type {ExecutionProviderChoices} from '@/hooks/useExecutionProviderOptions';
import type {ExecutionProviderName} from '@/types/execution-provider';
import type {RtmPosePipeline} from '@/store/slices/mocap';
import {serverUrls} from '@/services';
import {type ExecutionProviderMenuOption, failedHere, needsDownload, needsOptIn} from '@/services/server/execution-providers';
import {requestProviderChoice} from '@/services/server/ep-packs';
import {COMPONENTS_TEXT, ComponentDownloadsDialog, useComponentDownloads} from '@/components/certification/ComponentDownloads';
import TrackerSettingsDialog from './tracker-settings-dialog';

/** The texts of the confirmation of an EP that needs no download (owner, 2026-12-17). */
export const PROVIDER_CHOICE_TEXT = {
    experimental: COMPONENTS_TEXT.experimental,
    failedHere: (label: string) => `${label} failed on this system before, so Auto does not use it. It may fail again. `
        + 'If you have problems, choose Auto or CPU.',
    use: 'Use it',
    cancel: 'Cancel',
} as const;

/** What a choice in the drop-down opens before it applies. */
export type ProviderDialog = {kind: 'download' | 'experimental' | 'failed'; key: string};

/** The dialog that a choice of an EP needs, or null when the choice applies at once. With certify on, a failed EP goes
 * to the quick check, as before. */
export function dialogFor(provider: Parameters<typeof needsDownload>[0] | undefined, certifyOn: boolean): ProviderDialog['kind'] | null {
    if (!provider) return null;
    if (needsDownload(provider)) return 'download';
    if (needsOptIn(provider)) return 'experimental';
    return !certifyOn && failedHere(provider) ? 'failed' : null;
}

/** An install that this window started for a choice: it applies when the server shows that install done. */
export interface InstallIntent {key: string; before: string; sawRun: boolean}

/** Where the install stands, from the server's current state only: running, done (the choice applies) or ended any other
 * way, also when the server is gone (the old choice stays). */
export function installOutcome(intent: InstallIntent, certification: Certification | null): 'running' | 'done' | 'ended' {
    if (!certification) return 'ended';
    const {pack_run: run, last_pack_result: result} = certification;
    if (run?.execution_provider === intent.key) return 'running';
    if (!intent.sawRun && JSON.stringify(result ?? null) === intent.before) return 'running'; // accepted, not yet in a state
    return result?.action === 'install' && result.execution_provider === intent.key && result.result === 'done' ? 'done' : 'ended';
}

/**
 * The choice of an EP in the drop-down: an EP that needs a download opens "Download components" for it, an experimental
 * EP with no download and (certify off) an EP that failed here ask first. `apply` makes the choice; it runs when the
 * install is done or after "Use it". The choice applies at the next start of processing.
 */
export function useProviderChoice(providers: ExecutionProviderChoices, apply: (provider: ExecutionProviderName) => void) {
    const [dialog, setDialog] = useState<ProviderDialog | null>(null);
    const [intent, setIntent] = useState<InstallIntent | null>(null);
    const {certification} = providers;
    useEffect(() => {
        if (!intent) return;
        const outcome = installOutcome(intent, certification);
        if (outcome === 'running') {
            if (!intent.sawRun && certification?.pack_run?.execution_provider === intent.key) setIntent({...intent, sawRun: true});
            return;
        }
        setIntent(null);
        if (outcome === 'done') {
            apply(intent.key);
            setDialog(current => current?.key === intent.key ? null : current);
        }
    }, [intent, certification, apply]);
    return {
        dialog,
        /** Opens the dialog that the choice needs; false when the choice can apply at once. */
        open: (provider: ExecutionProviderName | null): boolean => {
            const kind = provider === null ? null : dialogFor(providers.providerOf(provider), providers.certifyOn);
            if (kind && provider !== null) setDialog({kind, key: provider});
            return kind !== null;
        },
        close: () => setDialog(null),
        installStarted: (key: string) => setIntent({key, before: JSON.stringify(certification?.last_pack_result ?? null), sawRun: false}),
    };
}

/** The dialog of a choice: "Download components" for the EP, or the confirmation of an EP that needs no download. */
export function ProviderChoiceDialog({dialog, providers, pipeline, onClose, onInstallStarted, onUse}: {
    dialog: ProviderDialog; providers: ExecutionProviderChoices; pipeline: RtmPosePipeline; onClose: () => void;
    onInstallStarted: (key: string) => void; onUse: (key: string) => void;
}) {
    const labelOf = (key: string) => providers.providerOf(key)?.label ?? key;
    if (dialog.kind === 'download') {
        return <DownloadForProvider providerKey={dialog.key} pipeline={pipeline} labelOf={labelOf} onClose={onClose}
                                    onStarted={() => onInstallStarted(dialog.key)}/>;
    }
    return <ConfirmProvider dialog={dialog} label={labelOf(dialog.key)} providers={providers} onClose={onClose} onUse={onUse}/>;
}

function DownloadForProvider({providerKey, pipeline, labelOf, onClose, onStarted}: {
    providerKey: string; pipeline: RtmPosePipeline; labelOf: (key: string) => string; onClose: () => void; onStarted: () => void;
}) {
    const downloads = useComponentDownloads(pipeline, providerKey);
    return <ComponentDownloadsDialog downloads={downloads} labelOf={labelOf} onClose={onClose} onStarted={onStarted}
        skip={COMPONENTS_TEXT.cancel}/>;
}

function ConfirmProvider({dialog, label, providers, onClose, onUse}: {
    dialog: ProviderDialog; label: string; providers: ExecutionProviderChoices; onClose: () => void; onUse: (key: string) => void;
}) {
    const [refusal, setRefusal] = useState<string | null>(null);
    const use = async () => {
        const text = await requestProviderChoice(serverUrls.getHttpUrl(), dialog.kind === 'failed' ? 'clear_failure' : 'opt_in', dialog.key)
            .catch(error => String(error));
        if (text) return setRefusal(text);
        providers.reload();
        onUse(dialog.key);
    };
    return <TrackerSettingsDialog compact title={label} onClose={onClose} footer={<>
        <ButtonSm text={PROVIDER_CHOICE_TEXT.cancel} buttonType="secondary" onClick={onClose}/>
        <ButtonSm text={PROVIDER_CHOICE_TEXT.use} textColor="text-white" className="primary accent" onClick={() => void use()}/>
    </>}>
        <p className="text sm text-warning" role="note">
            {dialog.kind === 'failed' ? PROVIDER_CHOICE_TEXT.failedHere(label) : PROVIDER_CHOICE_TEXT.experimental}</p>
        {refusal && <p className="settings-note settings-note-error" role="alert">{refusal}</p>}
    </TrackerSettingsDialog>;
}

/**
 * The Execution provider drop-down: Auto and each EP of the menu, with the download icon of an EP that needs a download.
 * A choice that needs a dialog opens it first; `onChange` gets each other choice, and returns false when the choice
 * did not apply (a quick check first). The drop-down then shows the setting again.
 */
export function ExecutionProviderControl({value, options, providers, pipeline, onChange}: {
    value: ExecutionProviderName | null; options: (ExecutionProviderMenuOption & {value: string})[];
    providers: ExecutionProviderChoices; pipeline: RtmPosePipeline; onChange: (provider: string) => boolean;
}) {
    const apply = (key: string) => onChange(key);
    const choice = useProviderChoice(providers, apply);
    // The drop-down shows its own pick at once: a pick that does not apply remounts it, so it shows the setting again.
    const [picks, setPicks] = useState(0);
    return <>
        <NameDropdownSelector key={picks} className="flex-1" ariaLabel="Execution provider" initialValue={value ?? 'auto'} options={options}
            onChange={provider => {
                if (choice.open(provider === 'auto' ? null : provider) || !onChange(provider)) setPicks(count => count + 1);
            }}/>
        {choice.dialog && <ProviderChoiceDialog dialog={choice.dialog} providers={providers} pipeline={pipeline}
            onClose={choice.close} onInstallStarted={choice.installStarted} onUse={key => {choice.close(); apply(key);}}/>}
    </>;
}
