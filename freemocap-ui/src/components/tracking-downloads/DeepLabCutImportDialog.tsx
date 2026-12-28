// The import of a DeepLabCut project of the user. The server converts it to a model and a pipeline on its computer (decision 9WQ2).
import {useEffect, useState} from 'react';
import ButtonSm from '@/components/ui-components/ButtonSm';
import SettingRow from '@/components/common/settings-layout/setting-row';
import SettingSelectInput from '@/components/common/settings-layout/setting-select-input';
import TrackerSettingsDialog from '@/components/mocap-setup/tracker-settings-dialog';
import {progressOf, type TrackingLibraryControls} from '@/hooks/useTrackingLibrary';
import {electronIpc} from '@/services/electron-ipc/electron-ipc';
import {megabytes} from '@/services/server/pipeline-setup';
import {importProject, inspectProject, installConverter, type DeepLabCutProject, type TrackingLibrary} from '@/services/server/tracking-library';
import DownloadButton from './DownloadButton';

const CONVERTER = 'deeplabcut_converter', IMPORT = 'deeplabcut_import';
const NAME_INFO = {title: 'Pipeline name', text: 'The name in the pipeline menu. The model gets the same name.'};
const RUN_INFO = {title: 'Training run', text: 'The project has more than one trained model. Select the one to import.'};
const SIZE_INFO = {title: 'Picture size', text: 'The size of the camera picture in pixels, as DeepLabCut got it. The model works best at the size of its training videos.'};

export interface ImportChoices {name: string; run: string | null; width: string; height: string}
const sizeText = ([width, height]: [number, number]) => `${width}x${height}`;

/** The first answers: what the project says, and nothing where the user must select. */
export function choicesFor(project: DeepLabCutProject): ImportChoices {
    const [size, another] = project.video_sizes;
    return {name: project.task, run: project.run, width: size && !another ? String(size[0]) : '', height: size && !another ? String(size[1]) : ''};
}

/** What the server gets, or null while an answer is absent. */
export function importRequest(folder: string, {name, run, width, height}: ImportChoices) {
    const size: [number, number] = [Number(width), Number(height)];
    return name.trim() && run && size.every(side => Number.isInteger(side) && side > 0) ? {folder, name: name.trim(), run, size} : null;
}

function ProjectRows({project, choices, onChange}: {project: DeepLabCutProject; choices: ImportChoices; onChange: (choices: ImportChoices) => void}) {
    const select = 'Select…', sizes = project.video_sizes.map(sizeText);
    const number = (label: string, key: 'width' | 'height') => <input className="setting-text-input" type="number" min={32} aria-label={label} placeholder={label}
        value={choices[key]} onChange={event => onChange({...choices, [key]: event.target.value})}/>;
    return <>
        <SettingRow label="Pipeline name" info={NAME_INFO} control={<input className="setting-text-input" type="text" aria-label="Pipeline name"
            value={choices.name} onChange={event => onChange({...choices, name: event.target.value})}/>}/>
        {project.run === null && <SettingRow label="Training run" info={RUN_INFO} control={<SettingSelectInput label="Training run" value={choices.run ?? ''}
            options={[{label: select, value: ''}, ...project.runs.map(run => ({label: run, value: run}))]} onChange={run => onChange({...choices, run: run || null})}/>}/>}
        {sizes.length > 1 && <SettingRow label="Picture size" info={SIZE_INFO} control={<SettingSelectInput label="Picture size" value={choices.width ? `${choices.width}x${choices.height}` : ''}
            options={[{label: select, value: ''}, ...sizes.map(size => ({label: size.replace('x', ' × '), value: size}))]}
            onChange={size => {const [width = '', height = ''] = size.split('x'); onChange({...choices, width, height});}}/>}/>}
        {!sizes.length && <SettingRow label="Picture size" info={SIZE_INFO} control={<>{number('Width', 'width')}{number('Height', 'height')}</>}/>}
    </>;
}

export default function DeepLabCutImportDialog({library, controls, onDone, onRemoveConverter, onClose}: {
    library: TrackingLibrary; controls: Pick<TrackingLibraryControls, 'download' | 'queue' | 'failures' | 'start' | 'cancel'>;
    /** It gets the key of the new pipeline. */
    onDone: (key: string) => void;
    onRemoveConverter: () => void; onClose: () => void;
}) {
    const {download, queue, failures, start, cancel} = controls;
    const converter = library.deeplabcut_converter;
    const [folder, setFolder] = useState('');
    const [project, setProject] = useState<DeepLabCutProject | null>(null);
    const [choices, setChoices] = useState<ImportChoices | null>(null);
    const [reading, setReading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    /** This window saw the import run, so its end closes the window. */
    const [seen, setSeen] = useState(false);
    /** The name that the server has already. */
    const [taken, setTaken] = useState<string | null>(null);
    const installing = progressOf(CONVERTER, [CONVERTER], download, queue), importing = progressOf(IMPORT, [IMPORT], download, queue);
    const request = choices && importRequest(folder, choices);
    const exists = request !== null && request.name === taken;

    const isImporting = importing !== null;
    useEffect(() => {if (isImporting) setSeen(true);}, [isImporting]);
    const done = seen && !importing && !failures[IMPORT] && download?.kind === IMPORT && download.state === 'done' ? download.name : null;
    useEffect(() => {if (done) onDone(done);}, [done, onDone]);

    const read = async (path: string) => {
        if (!path) return;
        setFolder(path);
        setProject(null);
        setChoices(null);
        setError(null);
        setReading(true);
        try {
            const found = await inspectProject(path);
            setProject(found);
            setChoices(choicesFor(found));
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : String(reason));
        } finally {
            setReading(false);
        }
    };
    const choose = async () => read(await electronIpc!.fileSystem.selectDirectory.mutate(folder ? {defaultPath: folder} : undefined) ?? '');
    const begin = () => start({key: IMPORT, wants: [IMPORT], command: () => importProject({...request!, replace: exists}).catch(reason => {
        if (reason.cause === 412) setTaken(request!.name);
        throw reason;
    })});
    const job = converter.installed ? IMPORT : CONVERTER;
    // The job can have failed while no window was open. The question about a name goes when the user changes the name.
    const problem = error ?? (taken !== null && !exists ? null : failures[job] ?? (download?.kind === job && download.state === 'failed' ? download.error : null));

    return <TrackerSettingsDialog compact title="Import DeepLabCut project" className="downloads-import-dialog" onClose={onClose} footer={<>
        <ButtonSm text={importing ? 'Close' : 'Cancel'} className="secondary" onClick={onClose}/>
        {converter.installed && !importing && <ButtonSm text={exists ? 'Replace and import' : 'Import'} className="primary accent" textColor="text-white" disabled={!request} onClick={begin}/>}
    </>}>
        <p className="settings-note">Use a model that you trained in DeepLabCut. FreeMoCap converts it on this computer, and it uploads nothing.
            {' '}It can import single-animal projects of DeepLabCut 3 with a ResNet or HRNet model.</p>
        {!converter.installed ? <div className="downloads-converter">
            <p className="settings-note">{converter.reason
                ?? `This needs the DeepLabCut converter: a download of ${megabytes(converter.download_bytes)} that uses ${megabytes(converter.disk_bytes)} on this computer.`}</p>
            {!converter.reason && <DownloadButton name="the DeepLabCut converter" progress={installing} action="download" lock="" onRemove={() => {}} onCancel={() => cancel(CONVERTER)}
                onDownload={() => start({key: CONVERTER, wants: [CONVERTER], command: installConverter})}/>}
        </div> : importing ? <div className="downloads-converter">
            <p className="settings-note">Converting the project. This can take some minutes. You can close this window.</p>
            <DownloadButton name="the import" progress={importing} action={null} lock="" onDownload={() => {}} onRemove={() => {}} onCancel={() => cancel(IMPORT)}/>
        </div> : <>
            <SettingRow label="Project folder" info={{title: 'Project folder', text: 'The folder that DeepLabCut made for your project. It has the file config.yaml.'}}
                control={electronIpc ? <button type="button" className="setting-path-button" disabled={reading} title={folder || undefined} onClick={() => void choose()}>{folder || 'Choose the project folder…'}</button>
                    : <input className="setting-text-input" type="text" aria-label="Project folder" placeholder="Path of the folder on the server" value={folder} disabled={reading}
                        onChange={event => {setFolder(event.target.value); setProject(null); setChoices(null);}} onBlur={() => {if (!project) void read(folder.trim());}}/>}/>
            {reading && <p className="settings-note" role="status">Reading the project…</p>}
            {project && choices && <ProjectRows project={project} choices={choices} onChange={setChoices}/>}
        </>}
        {problem && <p className="settings-note settings-note-error" role="alert">{problem}</p>}
        {converter.installed && !importing && <p className="settings-note">The DeepLabCut converter uses {megabytes(converter.disk_bytes)}.{' '}
            <ButtonSm text="Remove the converter" className="quaternary downloads-link" onClick={onRemoveConverter}/></p>}
    </TrackerSettingsDialog>;
}
