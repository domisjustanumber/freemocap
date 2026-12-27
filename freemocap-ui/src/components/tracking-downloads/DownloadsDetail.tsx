import {useState, type ReactNode} from 'react';
import ButtonSm from '@/components/ui-components/ButtonSm';
import IconButton from '@/components/ui-components/IconButton';
import type {LibraryModel, LibraryPipeline, LibraryProvider, TrackingLibrary} from '@/services/server/tracking-library';
import {megabytes} from '@/services/server/pipeline-setup';
import DownloadButton from './DownloadButton';
import {filesOf, licenseName, licenseNote, precisionName, SOURCES, usablePrecisions, type Kind, type Row} from './library-view';
import type {RowCommands} from './DownloadsList';

const Facts = ({facts}: {facts: [string, ReactNode][]}) => <>
    <h3 className="settings-group-heading">About</h3>
    <table className="pipeline-metrics-table"><tbody>{facts.map(([name, value]) =>
        <tr key={name}><td className="pipeline-metrics-row-label">{name}</td><td className={name === 'Id' ? 'downloads-id' : undefined}>{value}</td></tr>)}</tbody></table>
</>;

const LicenseLink = ({id, url}: {id: string; url: string | null}) => url
    ? <a href={url} target="_blank" rel="noreferrer">{licenseName(id)}</a> : <>{licenseName(id)}</>;

function TrainingData({model}: {model: LibraryModel}) {
    const [open, setOpen] = useState(false);
    const datasets = model.license?.datasets ?? [];
    if (!datasets.length) return <p className="settings-note">Training data: not known.{model.license?.training_note && ` ${model.license.training_note}`}</p>;
    return <>
        <ButtonSm text={open ? 'Hide the training data' : `Show the ${datasets.length} sets of training data and their licenses`} className="quaternary downloads-link" onClick={() => setOpen(!open)}/>
        {open && <table className="pipeline-metrics-table"><tbody>{datasets.map(data => <tr key={`${data.use}:${data.name}`}>
            <td>{data.name}{data.use !== 'training' && <span className="text sm downloads-sub">{data.use}</span>}</td>
            <td><LicenseLink id={data.license.id} url={data.license.url}/>{data.note && <span className="text sm downloads-sub">{data.note}</span>}</td>
        </tr>)}</tbody></table>}
    </>;
}

function Licenses({row, models}: {row: Row; models: LibraryModel[]}) {
    return <>
        <h3 className="settings-group-heading">Licenses</h3>
        <p className="settings-note">{licenseNote(row, models.length === 1)}</p>
        {models.map(model => <div key={model.id}>
            <table className="pipeline-metrics-table"><tbody><tr>
                <td className="text-white">{models.length > 1 ? model.name : 'Model'}</td>
                <td>{model.license ? <LicenseLink id={model.license.model.id} url={model.license.model.url}/> : 'Not recorded'}</td>
            </tr></tbody></table>
            {model.license && <TrainingData model={model}/>}
        </div>)}
    </>;
}

interface DetailProps {library: TrackingLibrary; row: Row; commands: RowCommands}

function PipelineDetail({library, row, commands, pipeline}: DetailProps & {pipeline: LibraryPipeline}) {
    const files = filesOf(library), models = library.models.filter(model => pipeline.models.includes(model.id));
    const here = new Set([...files.values()].filter(file => file.place !== null).map(file => file.id));
    const [only] = usablePrecisions(library, pipeline, here);
    const lost = [...new Set(row.missing.map(id => precisionName(files.get(id)!)))];
    return <>
        <h3 className="settings-group-heading">Models it runs</h3>
        <table className="pipeline-metrics-table downloads-files"><tbody>{models.map(model => {
            const mine = model.files.filter(file => pipeline.files.includes(file.id));
            const bytes = mine.some(file => file.bytes === null) ? null : mine.reduce((sum, file) => sum + file.bytes!, 0);
            return <tr key={model.id}>
                <td><ButtonSm text={[model.name, mine[0]?.size].filter(Boolean).join(', ')} className="quaternary downloads-link" onClick={() => commands.show('model', model.id)}/></td>
                <td className="num">{megabytes(bytes)}{row.place === 'part' && mine.some(file => file.place === null) && `, ${only} only`}</td>
            </tr>;
        })}</tbody></table>
        <Licenses row={row} models={models}/>
        <Facts facts={[['Source', SOURCES[row.source] ?? row.source], ...(pipeline.made_by_user ? [['Origin', pipeline.own_file ? 'Your pipelines folder' : pipeline.source] as [string, string]] : []),
            ['Version', pipeline.version], ['Id', pipeline.key]]}/>
        {row.place === 'part' && row.missing.every(id => files.get(id)!.downloadable) && commands.progress(row) === null && <div>
            <ButtonSm text={`Download the missing ${lost.join(' and ')}`} className="secondary" onClick={() => commands.download(row)}/></div>}
        {row.action === 'download' && pipeline.own_file && commands.canTrash && <div><ButtonSm text="Remove this pipeline" className="secondary" onClick={() => commands.remove(row)}/></div>}
    </>;
}

function ModelDetail({library, row, commands, model}: DetailProps & {model: LibraryModel}) {
    const users = library.pipelines.filter(pipeline => model.used_by.includes(pipeline.key));
    return <>
        {model.files.length > 0 && <>
            <h3 className="settings-group-heading">Files</h3>
            <table className="pipeline-metrics-table downloads-files">
                <thead><tr><th scope="col">Model size</th><th scope="col">Precision</th><th scope="col" className="num">File size</th><th scope="col" className="c-file" aria-label="Action"/></tr></thead>
                <tbody>{model.files.map(file => {
                    const own = file.place === 'own';
                    return <tr key={file.id}>
                        <td className="text-white">{file.size || 'One size'}</td>
                        <td className="text-white">{precisionName(file) || '—'}</td>
                        <td className="num">{megabytes(file.bytes)}</td>
                        <td className="c-file"><DownloadButton name={`${model.name} ${file.size} ${precisionName(file)}`} progress={commands.progress(row, file.id)}
                            action={file.place === null ? file.downloadable ? 'download' : null : file.place === 'downloaded' || (own && commands.canTrash) ? 'remove' : null}
                            lock={file.place === 'bundled' ? 'Bundled' : own ? 'Your own file' : 'Not available'}
                            onDownload={() => commands.download(row, file.id)} onRemove={() => commands.remove(row, file.id)} onCancel={() => commands.cancel(row, file.id)}/></td>
                    </tr>;
                })}</tbody>
            </table>
        </>}
        {users.length > 0 && <>
            <h3 className="settings-group-heading">Pipelines that use it</h3>
            {users.map(pipeline => <div key={pipeline.key}><ButtonSm text={pipeline.name} className="quaternary downloads-link" onClick={() => commands.show('pipeline', pipeline.key)}/></div>)}
        </>}
        <Licenses row={row} models={[model]}/>
        <Facts facts={[['Source', SOURCES[row.source] ?? row.source], ...(model.version ? [['Version', model.version] as [string, string]] : []), ['Id', model.id]]}/>
    </>;
}

function ProviderDetail({provider}: {provider: LibraryProvider}) {
    return <>
        {provider.reason && provider.installed !== false && <p className="settings-note text-warning">{provider.reason}</p>}
        <h3 className="settings-group-heading">Licenses</h3>
        {provider.licenses.length ? <table className="pipeline-metrics-table"><tbody>{provider.licenses.map(license =>
            <tr key={license.id}><td><LicenseLink id={license.id} url={license.url}/></td></tr>)}</tbody></table>
            : <p className="settings-note">FreeMoCap has no license page on record for this one.</p>}
        <Facts facts={[...(provider.installed === null ? [['Origin', 'Part of FreeMoCap, so it can’t be removed'] as [string, string]] : [
            ['Download', provider.download_bytes ? megabytes(provider.download_bytes) : 'Size not known'] as [string, string],
            ...(provider.installed ? [['On disk', provider.disk_bytes ? megabytes(provider.disk_bytes) : 'Size not known'] as [string, string]] : [])]),
            ...(provider.version ? [['Version', provider.version] as [string, string]] : []), ['Id', provider.key]]}/>
    </>;
}

/** The pop-out beside the list. It does not repeat the state and the button of the row. */
export default function DownloadsDetail({library, row, commands, onClose}: DetailProps & {onClose: () => void}) {
    const find = (kind: Kind) => row.kind === kind;
    const pipeline = find('pipeline') && library.pipelines.find(item => item.key === row.key);
    const model = find('model') && library.models.find(item => item.id === row.key);
    const provider = find('provider') && library.execution_providers.find(item => item.key === row.key);
    return <aside className="downloads-detail settings-layout" aria-label={`Details of ${row.name}`}>
        <div className="flex justify-content-space-between items-center gap-2">
            <span className="title text-white">{row.name}</span>
            <IconButton icon="close-icon" ariaLabel="Close details" onClick={onClose}/>
        </div>
        {row.about && <p className="settings-note">{row.about}</p>}
        {row.problem && <p className="settings-note settings-note-error">{row.problem}</p>}
        {row.experimental && <p className="settings-note text-warning">Experimental: for tests, not for recordings that matter.</p>}
        {pipeline && <PipelineDetail library={library} row={row} commands={commands} pipeline={pipeline}/>}
        {model && <ModelDetail key={model.id} library={library} row={row} commands={commands} model={model}/>}
        {provider && <ProviderDetail provider={provider}/>}
    </aside>;
}
