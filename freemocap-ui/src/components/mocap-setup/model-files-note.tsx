import {type ReactNode, useEffect, useSyncExternalStore} from 'react';
import {ButtonSm, Checkbox} from '@skellycam/style';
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

/** The status of a ticked row once its download started, from the server's state only (the look of the certify tables). */
export interface RowStatus {kind: 'waiting' | 'running' | 'done' | 'failed' | 'cancelled'; text: string}

/** The last cell of a row: its size, or its status with the turning icon while it runs. */
export const sizeOrStatus = (size: string, status?: RowStatus) => status ? <td role="status">
    <span className="flex flex-row items-center gap-1 flex-end">
        {status.kind === 'running' && <span className="icon loader-icon icon-size-20" role="img" aria-label="Running"/>}
        <span className={status.kind === 'failed' ? 'text-error' : status.kind === 'running' ? 'text-white' : 'text-gray'}>{status.text}</span>
    </span>
</td> : <td className="num text-gray">{size}</td>;

/** The body of the dialog: the source, the files with a tick box each, the total of the ticked files and the warnings.
 * `extra` is one more row of the table (the EP pack of the "Download components" dialog) and its ticked bytes.
 * `status`: the download started; the rows keep their place, the tick boxes lock and the last column shows each
 * ticked row's status (undefined: the row keeps its size). */
export function ModelFilesConsent({plan, ticked, onToggle, extra, status}: {
    plan: ModelFilesPlan; ticked: readonly string[]; onToggle: (name: string) => void; extra?: {row: ReactNode; bytes: number};
    status?: (name: string) => RowStatus | undefined;
}) {
    return <div className="flex flex-col gap-2">
        {plan.files.length > 0 && <p className="text sm text-white">{MODEL_FILES_TEXT.source(plan.hosts)}</p>}
        <table className="data-table model-files-table">
            <thead><tr>
                <th>File</th><th>Licence</th><th className="num">{status ? MODEL_FILES_TEXT.status : MODEL_FILES_TEXT.size}</th>
            </tr></thead>
            <tbody>
            {planRows(plan).map(row => <tr key={row.name}>
                <td><span className="model-files-name">
                    <Checkbox className="pl-0" label={row.filename} checked={ticked.includes(row.name)} disabled={Boolean(status)}
                              onChange={() => onToggle(row.name)}/>
                    <span className="text md text-gray">{row.serves}</span></span></td>
                <td className="text-gray text-nowrap">{row.licence}</td>
                {sizeOrStatus(row.size, status?.(row.name))}
            </tr>)}
            {extra?.row}
            <tr><td className="text-white">{MODEL_FILES_TEXT.total}</td><td/>
                <td className="num text-white">{tickedTotal(plan, ticked, extra?.bytes)}</td></tr>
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
        {view.plan && view.ticked && <TrackerSettingsDialog compact title={MODEL_FILES_TEXT.title} onClose={() => control.close()} footer={<>
            <ButtonSm text={MODEL_FILES_TEXT.cancel} buttonType="secondary" onClick={() => control.close()}/>
            <ButtonSm text={MODEL_FILES_TEXT.download} textColor="text-white" className="primary accent" onClick={() => void control.accept()}/>
        </>}>
            <ModelFilesConsent plan={view.plan} ticked={view.ticked} onToggle={name => control.toggle(name)}/>
        </TrackerSettingsDialog>}
    </>;
}
