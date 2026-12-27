import ButtonSm from '@/components/ui-components/ButtonSm';
import TrackerSettingsDialog from '@/components/mocap-setup/tracker-settings-dialog';
import {megabytes} from '@/services/server/pipeline-setup';
import type {TrackingLibrary} from '@/services/server/tracking-library';
import {storageOf, type RemovalPlan} from './library-view';

function Question({title, intro = '', lines, notes, button, disabled = false, onYes, onClose}: {
    title: string; intro?: string; lines: {name: string; size: string}[]; notes: RemovalPlan['notes'];
    button: string; disabled?: boolean; onYes: () => void; onClose: () => void;
}) {
    return <TrackerSettingsDialog compact title={title} onClose={onClose} footer={<>
        <ButtonSm text="Cancel" className="secondary" onClick={onClose}/>
        <ButtonSm text={button} className="btn-danger" textColor="text-white" disabled={disabled} onClick={onYes}/>
    </>}>
        {intro && <p className="settings-note">{intro}</p>}
        {lines.length > 0 && <table className="pipeline-metrics-table"><tbody>{lines.map(line =>
            <tr key={line.name}><td className="text-white">{line.name}</td><td className="num">{line.size}</td></tr>)}</tbody></table>}
        {notes.map(note => <p key={note.text} className={`settings-note${note.caution ? ' text-warning' : ''}`}>{note.text}</p>)}
    </TrackerSettingsDialog>;
}

export function RemovalDialog({plan, onYes, onClose}: {plan: RemovalPlan; onYes: () => void; onClose: () => void}) {
    return <Question title={plan.title} intro={plan.intro} lines={plan.files} notes={plan.notes} disabled={!plan.removal && !plan.trash.length}
        button={plan.bytes ? `Remove (${megabytes(plan.bytes)})` : 'Remove'} onYes={onYes} onClose={onClose}/>;
}

export function DeleteAllDialog({library, onYes, onClose}: {library: TrackingLibrary; onYes: () => void; onClose: () => void}) {
    const {downloads, downloaded, bundled, own} = storageOf(library);
    const stay = [own ? 'your own files' : '', bundled ? 'the files that came with the installer' : ''].filter(Boolean).join(' and ');
    return <Question title="Delete all downloads?" lines={downloads.map(({name, bytes}) => ({name, size: megabytes(bytes)}))}
        notes={[{text: 'Pipelines that need these files stop working until you download them again.', caution: true},
            ...(stay ? [{text: `${stay[0].toUpperCase()}${stay.slice(1)} stay.`, caution: false}] : [])]}
        button={`Delete all (${megabytes(downloaded)})`} onYes={onYes} onClose={onClose}/>;
}
