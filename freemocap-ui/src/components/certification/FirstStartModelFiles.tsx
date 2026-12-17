import {useEffect, useMemo, useSyncExternalStore} from 'react';
import {ButtonSm, SubactionHeader} from '@skellycam/style';
import type {ModelDownload} from '@freemocap/client';
import {useAppSelector} from '@/store';
import {serverUrls} from '@/services';
import {endedText, isActive, MODEL_FILES_TEXT, ModelFilesControl, type ModelFilesView} from '@/services/server/model-files';
import {ModelFilesConsent, ModelFilesRow} from '@/components/mocap-setup/model-files-note';

/** The detection pipeline that a new install uses. */
const FIRST_PIPELINE = 'default';

/** The absent model files of the default pipeline with their consent, or the running download. Nothing when each file
 * is on this system, except after a download of this server session. */
export function FirstStartModelFilesView({view, job, onToggle, onDownload, onAsk, onCancel}: {
    view: ModelFilesView; job: ModelDownload | null; onToggle: (name: string) => void; onDownload: () => void;
    onAsk: () => void; onCancel: () => void;
}) {
    const {plan, ticked, error} = view;
    if (!error && !isActive(job) && (!plan || (plan.complete && job?.state !== 'done'))) return null;
    const consent = plan && ticked && plan.files.length > 0 && !isActive(job);
    const ended = endedText(job, FIRST_PIPELINE);
    return <div className="flex flex-col gap-2 bg-secondary p-2 br-1">
        <SubactionHeader text="Model files" className="text-gray"/>
        {consent ? <>
            <p className="text sm text-white">FreeMoCap needs these files to find people in the images. Download them before you record.</p>
            <ModelFilesConsent plan={plan} ticked={ticked} onToggle={onToggle}/>
            {ended && <p className="text sm text-error" role="status">{ended}</p>}
            <span className="flex flex-row">
                <ButtonSm text={MODEL_FILES_TEXT.download} textColor="text-white" className="primary accent" onClick={onDownload}/>
            </span>
        </> : <ModelFilesRow view={view} job={job} pipeline={FIRST_PIPELINE} onDownload={onAsk} onCancel={onCancel}/>}
    </div>;
}

/** The model files in the first-start window, above the quick check (ADR-F46B). It reads the plan when the window
 * opens, on a new server, and when a download ends. */
export function FirstStartModelFiles() {
    const {isConnected, serverPid, modelDownload: job} = useAppSelector(state => state.connection);
    const endpoint = serverUrls.getHttpUrl();
    const serverKey = `${endpoint}:${serverPid}:${isConnected}`;
    const control = useMemo(() => new ModelFilesControl(), []);
    const view = useSyncExternalStore(control.subscribe, control.snapshot, control.snapshot);
    const ended = job && !isActive(job) ? JSON.stringify(job) : '';
    const read = () => void control.read(endpoint, serverKey, FIRST_PIPELINE, true);
    useEffect(() => {
        if (isConnected) read();
    }, [control, endpoint, serverKey, isConnected, ended]);
    if (!isConnected) return null;
    return <FirstStartModelFilesView view={view} job={job} onToggle={name => control.toggle(name)}
                                     onDownload={() => void control.accept()} onAsk={read} onCancel={() => control.cancel()}/>;
}
