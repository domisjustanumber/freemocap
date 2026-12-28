// The "Tracking downloads" window (decision K3WD): what tracking uses on this computer, and what it can download.
import {useCallback, useState, useSyncExternalStore} from 'react';
import ButtonSm from '@/components/ui-components/ButtonSm';
import IconButton from '@/components/ui-components/IconButton';
import TrackerSettingsDialog from '@/components/mocap-setup/tracker-settings-dialog';
import {useTrackingLibrary} from '@/hooks/useTrackingLibrary';
import {electronIpc} from '@/services/electron-ipc/electron-ipc';
import {megabytes} from '@/services/server/pipeline-setup';
import {checkForNew} from '@/services/server/tracking-library';
import '@/components/pipeline-metrics/pipeline-metrics.css';
import DeepLabCutImportDialog from './DeepLabCutImportDialog';
import DownloadsList from './DownloadsList';
import OnlineSourcesDialog from './OnlineSourcesDialog';
import {DeleteAllDialog, RemovalDialog} from './RemovalDialog';
import {converterRemoval, storageOf, type RemovalPlan} from './library-view';
import {closeTrackingDownloads, openTrackingDownloads, subscribeToTrackingDownloads, trackingDownloadsTarget, type DownloadsTarget} from './open-tracking-downloads';
import './tracking-downloads.css';

function DownloadsWindow({target}: {target: DownloadsTarget}) {
    const controls = useTrackingLibrary();
    const {answer, error, isConnected, run, remove, removeAll} = controls;
    const [dialog, setDialog] = useState<'sources' | 'all' | 'import' | RemovalPlan | null>(null);
    const imported = useCallback((key: string) => {setDialog(null); openTrackingDownloads({kind: 'pipeline', key});}, []);
    const [checked, setChecked] = useState<string | null>(null);
    const [busy, setBusy] = useState<'check' | 'remove' | null>(null);
    if (!answer) return <TrackerSettingsDialog title="Tracking downloads" className="downloads-window" onClose={closeTrackingDownloads}>
        <p className={`settings-note${error ? ' settings-note-error' : ''}`} role={error ? 'alert' : 'status'}>
            {error ?? (isConnected ? 'Reading what this computer has…' : 'Connect to the FreeMoCap server to see its downloads.')}</p>
    </TrackerSettingsDialog>;

    const {library, folder} = answer;
    const storage = storageOf(library);
    const confirm = (command: () => Promise<unknown>) => {
        setDialog(null);
        setBusy('remove');
        void command().finally(() => setBusy(null));
    };
    const check = () => {
        setBusy('check');
        setChecked(null);
        void run(async () => {
            const {error: problem} = await checkForNew();
            if (problem) throw new Error(problem);
            setChecked('Checked just now');
        }).finally(() => setBusy(null));
    };
    return <TrackerSettingsDialog title="Tracking downloads" className="downloads-window" onClose={closeTrackingDownloads} footer={<>
        <p className="settings-note num downloads-total">{megabytes(storage.total)} on this computer
            <span className="downloads-sub" role="status">{library.online ? checked : 'Online repositories are off'}</span></p>
        <ButtonSm text="Delete all downloads" className="quaternary" disabled={!storage.downloads.length || busy !== null} onClick={() => setDialog('all')}/>
        {electronIpc && <ButtonSm text="Open downloads folder" className="quaternary" title={folder}
            onClick={() => void run(async () => {await electronIpc!.fileSystem.openFolder.mutate({path: folder});})}/>}
        <ButtonSm text={busy === 'check' ? 'Checking…' : 'Check for new'} className="quaternary" disabled={!library.online || busy !== null} onClick={check}/>
        <IconButton icon="settings-icon" title="Online sources" ariaLabel="Online sources" onClick={() => setDialog('sources')}/>
        <ButtonSm text="Done" className="primary accent" textColor="text-white" onClick={closeTrackingDownloads}/>
    </>}>
        {error && dialog !== 'sources' && <p className="settings-note settings-note-error downloads-error" role="alert">{error}</p>}
        <DownloadsList key={`${target.kind}:${target.key}`} target={target} library={library} controls={controls} canTrash={electronIpc !== null} busy={busy === 'remove'} onRemove={setDialog} onImport={() => setDialog('import')}/>
        {dialog === 'sources' ? <OnlineSourcesDialog library={library} error={error} run={run} onClose={() => setDialog(null)}/>
            : dialog === 'all' ? <DeleteAllDialog library={library} onYes={() => confirm(removeAll)} onClose={() => setDialog(null)}/>
                : dialog === 'import' ? <DeepLabCutImportDialog library={library} controls={controls} onDone={imported}
                    onRemoveConverter={() => setDialog(converterRemoval(library))} onClose={() => setDialog(null)}/>
                : dialog && <RemovalDialog plan={dialog} onYes={() => confirm(() => remove(dialog.removal, dialog.trash))} onClose={() => setDialog(null)}/>}
    </TrackerSettingsDialog>;
}

/** The window, while any part of the application asks for it. */
export default function TrackingDownloadsWindow() {
    const target = useSyncExternalStore(subscribeToTrackingDownloads, trackingDownloadsTarget);
    return target && <DownloadsWindow target={target}/>;
}
