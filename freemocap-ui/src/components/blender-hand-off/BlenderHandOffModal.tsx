import {useCallback, useEffect, useState} from 'react';
import Modal from '@/components/ui-components/Modal';
import ButtonSm from '@/components/ui-components/ButtonSm';
import Callout from '@/components/ui-components/Callout';
import SegmentedControl from '@/components/ui-components/SegmentedControl';
import {serverClient} from '@/services/server/sdk';
import {useElectronIPC} from '@/services/electron-ipc/electron-ipc';
import {getDetailedErrorMessage} from '@/store/slices/thunk-helpers';
import {BLENDER_DOWNLOAD_URL, type HandOffResult, handOffSteps} from './hand-off-steps';

interface BlenderHandOffModalProps {
    open: boolean;
    onClose: () => void;
    recordingFolderPath: string | null | undefined;
}

type Targets = {versions: string[]; default_version: string};

/** The snap and the Flatpak cannot start the Blender of the user (ADR-VM15). This dialog saves
 * the add-on file in the recording folder and tells the user how to import the recording. */
export function BlenderHandOffModal({open, onClose, recordingFolderPath}: BlenderHandOffModalProps) {
    const {api} = useElectronIPC();
    const [targets, setTargets] = useState<Targets | null>(null);
    const [version, setVersion] = useState<string | null>(null);
    const [result, setResult] = useState<HandOffResult | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        if (!open || targets) return;
        serverClient().responses.hand_off_targets_freemocap_blender_hand_off_targets_get()
            .then(async response => {
                if (!response.ok) throw new Error(await getDetailedErrorMessage(response));
                const data = await response.json() as Targets;
                setTargets(data);
                setVersion(current => current ?? data.default_version);
            })
            .catch(err => setError(err instanceof Error ? err.message : String(err)));
    }, [open, targets]);

    useEffect(() => {
        if (!open || !version || !recordingFolderPath) return;
        let live = true;
        setBusy(true);
        setError(null);
        setResult(null);
        serverClient().responses.hand_off_freemocap_blender_hand_off_post({
            headers: {'Content-Type': 'application/json'},
            body: {recordingFolderPath, blenderVersion: version},
        })
            .then(async response => {
                if (!response.ok) throw new Error(await getDetailedErrorMessage(response));
                const data = await response.json() as HandOffResult;
                if (live) setResult(data);
            })
            .catch(err => { if (live) setError(err instanceof Error ? err.message : String(err)); })
            .finally(() => { if (live) setBusy(false); });
        return () => { live = false; };
    }, [open, version, recordingFolderPath]);

    const openRecordingFolder = useCallback(() => {
        if (!api || !recordingFolderPath) return;
        api.fileSystem.openFolder.mutate({path: recordingFolderPath})
            .catch(err => setError(err instanceof Error ? err.message : String(err)));
    }, [api, recordingFolderPath]);

    const footer = <>
        <ButtonSm text="Close" buttonType="quaternary" onClick={onClose}/>
        <ButtonSm text="Download Blender" buttonType="secondary" rightSideIcon="externallink"
            onClick={() => window.open(BLENDER_DOWNLOAD_URL, '_blank', 'noreferrer')}/>
        <ButtonSm text="Open recording folder" textColor="text-white" className="primary accent"
            onClick={openRecordingFolder} disabled={!recordingFolderPath}/>
    </>;

    return (
        <Modal open={open} onClose={onClose} title="Export to Blender" size="md" footer={footer}>
            <div className="flex flex-col gap-2">
                <p className="text sm text-gray text-wrap">
                    This install of FreeMoCap cannot start Blender. FreeMoCap saves the add-on file in the
                    recording folder, and you import the recording in Blender with the steps below.
                </p>
                {targets && <div className="flex flex-col gap-1">
                    <p className="text sm text-gray">Your Blender version</p>
                    <SegmentedControl size="sm" className="segmented-control-sm" value={version ?? targets.default_version} onChange={setVersion}
                        options={targets.versions.map(item => ({label: `Blender ${item}`, value: item}))}/>
                </div>}
                {!recordingFolderPath && <Callout tone="warning">Select a recording first.</Callout>}
                {error && <Callout tone="error"><p className="text sm text-wrap">{error}</p></Callout>}
                {busy && <p className="text sm text-gray" role="status">
                    Preparing the add-on file. The first time, this downloads its parts and can take a minute.
                </p>}
                {result && <ol className="flex flex-col gap-1 text sm text-white">
                    {handOffSteps(result).map((step, index) => <li key={index} className="flex flex-col gap-1">
                        <span className="text-wrap">{index + 1}. {step.text}</span>
                        {step.value && <span className="flex flex-row items-center gap-1">
                            <code className="font-mono text-wrap">{step.value}</code>
                            {step.copy && <ButtonSm text="Copy" buttonType="quaternary"
                                onClick={() => void navigator.clipboard.writeText(step.value ?? '')}/>}
                        </span>}
                    </li>)}
                </ol>}
            </div>
        </Modal>
    );
}
