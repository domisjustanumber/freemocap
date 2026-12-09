import {useEffect, useSyncExternalStore} from 'react';
import ButtonSm from '@/components/ui-components/ButtonSm';
import Checkbox from '@/components/ui-components/Checkbox';
import type {RtmPosePipeline} from '@/store/slices/mocap';
import {
    endedText, isActive, jobText, type ModelDownload, type ModelFilesControl, type ModelFilesPlan, type ModelFilesView,
    MODEL_FILES_TEXT, planRows, tickedTotal, tickedWarnings,
} from '@/services/server/model-files';
import TrackerSettingsDialog from './tracker-settings-dialog';

/** What the note needs from the settings window: its control, the server identity and the server's download state. */
export interface ModelFilesSource {
    control: ModelFilesControl;
    endpoint: string;
    /** The server identity: endpoint, process id and connection. */
    serverKey: string;
    isConnected: boolean;
    job: ModelDownload | null;
}

const cell = {padding: '4px 6px', verticalAlign: 'middle' as const};
const table = {width: '100%', borderCollapse: 'collapse' as const};
const action = (text: string, onClick: () => void) => <ButtonSm text={text} className="setting-action-button" onClick={onClick}/>;

/** The state of the model files of the chosen pipeline, under the "Skeleton detection pipeline" row (ADR-4YW3, ADR-KFW1). Everything comes from the
 * plan this window read last and the server's download state; "Download" never changes label or disables. */
export function ModelFilesRow({view, job, pipeline, onDownload, onCancel}: {
    view: ModelFilesView; job: ModelDownload | null; pipeline: RtmPosePipeline; onDownload: () => void; onCancel: () => void;
}) {
    const plan = view.plan;
    const ended = endedText(job, pipeline);
    const running = isActive(job) ? job : null;
    return <>
        {running ? <div className="settings-note settings-note-dismissable" role="status">
            <span>{jobText(running)}</span>
            {running.state === 'running' && action(MODEL_FILES_TEXT.cancel, onCancel)}
        </div> : plan && !plan.complete ? <div className="settings-note settings-note-dismissable" role="status">
            <span>{MODEL_FILES_TEXT.absent}</span>
            {plan.files.length > 0 && action(MODEL_FILES_TEXT.download, onDownload)}
        </div> : plan && job?.state === 'done' && job.rtmpose_pipeline === pipeline
            && <p className="settings-note" role="status">{MODEL_FILES_TEXT.present}</p>}
        {!running && plan && plan.no_address.length > 0 && <p className="settings-note">{MODEL_FILES_TEXT.noAddress(plan.no_address)}</p>}
        {!running && ended && <p className={`settings-note${job?.state === 'failed' ? ' settings-note-error' : ''}`} role="status">{ended}</p>}
        {view.error && <p className="settings-note settings-note-error" role="alert">{view.error}</p>}
    </>;
}

/** The body of the dialog: the source, the files with a tick box each, the total of the ticked files and the warnings. */
export function ModelFilesConsent({plan, ticked, onToggle}: {plan: ModelFilesPlan; ticked: readonly string[]; onToggle: (name: string) => void}) {
    return <div className="flex flex-col gap-2 p-2">
        <p className="text sm text-white">{MODEL_FILES_TEXT.source(plan.hosts)}</p>
        <table className="certify-table text sm" style={table}>
            <thead><tr className="text-darkgray" style={{textAlign: 'left'}}>
                <th style={cell}>File</th><th style={cell}>Licence</th><th style={cell}>Size</th>
            </tr></thead>
            <tbody>
            {planRows(plan).map(row => <tr key={row.name} className="border-1">
                <td style={cell}><Checkbox label={row.filename} checked={ticked.includes(row.name)} onChange={() => onToggle(row.name)}/>
                    <span className="text-gray">{row.serves}</span></td>
                <td style={cell} className="text-gray">{row.licence}</td>
                <td style={cell} className="text-gray">{row.size}</td>
            </tr>)}
            <tr className="border-1"><td style={cell} className="text-white">{MODEL_FILES_TEXT.total}</td><td style={cell}/>
                <td style={cell} className="text-white">{tickedTotal(plan, ticked)}</td></tr>
            </tbody>
        </table>
        {tickedWarnings(plan, ticked).map(text => <p key={text} className="text sm settings-note-error">{text}</p>)}
    </div>;
}

/** The note with its dialog. It reads the plan when it opens, on a new pipeline or server, and when a download ends. */
export function ModelFilesNote({source, pipeline}: {source: ModelFilesSource; pipeline: RtmPosePipeline}) {
    const {control, endpoint, serverKey, isConnected, job} = source;
    const view = useSyncExternalStore(control.subscribe, control.snapshot, control.snapshot);
    const ended = job && !isActive(job) ? JSON.stringify(job) : '';
    useEffect(() => {
        if (isConnected) void control.read(endpoint, serverKey, pipeline);
    }, [control, endpoint, serverKey, isConnected, pipeline, ended]);
    if (!isConnected) return null;  // what this window read belongs to a server that it no longer reaches
    return <>
        <ModelFilesRow view={view} job={job} pipeline={pipeline} onCancel={() => control.cancel()}
                       onDownload={() => void control.read(endpoint, serverKey, pipeline, true)}/>
        {view.plan && view.ticked && <TrackerSettingsDialog title={MODEL_FILES_TEXT.title} onClose={() => control.close()} footer={<>
            <ButtonSm text={MODEL_FILES_TEXT.download} textColor="text-white" className="primary accent" onClick={() => void control.accept()}/>
            <ButtonSm text={MODEL_FILES_TEXT.cancel} buttonType="secondary" onClick={() => control.close()}/>
        </>}>
            <ModelFilesConsent plan={view.plan} ticked={view.ticked} onToggle={name => control.toggle(name)}/>
        </TrackerSettingsDialog>}
    </>;
}
