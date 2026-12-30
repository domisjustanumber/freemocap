// The list of the "Tracking downloads" window, with its tabs, filters and pop-out.
import {useState, type ReactNode} from 'react';
import ButtonSm from '@/components/ui-components/ButtonSm';
import IconButton from '@/components/ui-components/IconButton';
import SegmentedControl from '@/components/ui-components/SegmentedControl';
import {TabbedContent} from '@/components/ui-components/TabbedContent';
import SettingsSummaryChip from '@/components/common/settings-layout/settings-summary-chip';
import {progressOf, type Progress, type TrackingLibraryControls} from '@/hooks/useTrackingLibrary';
import {downloadModelFiles, installExecutionProvider} from '@/services/server/pipeline-setup';
import {forgetDeclinedOffer} from '@/services/server/pipeline-start';
import {downloadSingleFiles, type TrackingLibrary} from '@/services/server/tracking-library';
import DownloadButton from './DownloadButton';
import DownloadsDetail from './DownloadsDetail';
import DownloadsFilters from './DownloadsFilters';
import {filterRows, NO_FILTERS, removalPlan, rowsOf, type Filters, type Kind, type RemovalPlan, type Row} from './library-view';
import type {DownloadsTarget} from './open-tracking-downloads';

const KINDS: Kind[] = ['pipeline', 'model', 'provider'];
const KIND_LABELS: Record<Kind, string> = {pipeline: 'Pipelines', model: 'Models', provider: 'Execution providers'};
const TABS = [...KINDS, 'plugin'] as const;
const SHOW = [{value: 'all', label: 'All'}, {value: 'here', label: 'On this computer'}, {value: 'absent', label: 'Not downloaded'}];
const PLACES = {here: 'On this computer', part: 'Partly on this computer', absent: 'Not downloaded'};

/** What a row, and one file of a row, can do. */
export interface RowCommands {
    progress: (row: Row, file?: string) => Progress | null;
    download: (row: Row, file?: string) => void;
    cancel: (row: Row, file?: string) => void;
    remove: (row: Row, file?: string) => void;
    show: (kind: Kind, key: string) => void;
    /** Only the desktop application can move a file to the recycle bin. */
    canTrash: boolean;
}

function RowName({row, failure}: {row: Row; failure?: string}) {
    return <span className="downloads-label">
        <span className="flex flex-wrap items-center gap-1">
            <span className="text bg text-white">{row.name}</span>
            {row.madeByUser && <><span className="icon icon-size-20 user-icon" aria-hidden="true"/><SettingsSummaryChip tone="quiet">Added by you</SettingsSummaryChip></>}
            {row.experimental && <><span className="icon icon-size-20 warning-icon" aria-hidden="true"/><SettingsSummaryChip tone="caution">Experimental</SettingsSummaryChip></>}
        </span>
        <span className={`text sm downloads-sub${failure || row.problem ? ' text-danger' : ' truncate'}`} role={failure ? 'alert' : undefined}>
            {failure ? `The download failed: ${failure}` : row.problem ?? row.about}</span>
    </span>;
}

function DownloadsTable({rows, selected, failures, commands, busy, sorted, onSort, onSelect}: {
    rows: Row[]; selected: string | null; failures: Record<string, string>; commands: RowCommands; busy: boolean; sorted: boolean; onSort: () => void; onSelect: (key: string) => void;
}) {
    return <table className="pipeline-metrics-table downloads-table">
        <thead><tr>
            <th scope="col" className="c-name">Name</th><th scope="col" className="c-license">License</th>
            <th scope="col" className="c-size num" aria-sort={sorted ? 'descending' : undefined}><button type="button" className="button downloads-sort" aria-pressed={sorted} onClick={onSort}>
                {sorted ? 'Size, largest first' : 'Size'}<span className="icon sort-icon icon-size-20"/></button></th>
            <th scope="col" className="c-action" aria-label="Action"/><th scope="col" className="c-more" aria-label="Details"/>
        </tr></thead>
        <tbody>{rows.map(row => <tr key={row.key} className={row.key === selected ? 'selected' : undefined}>
            <th scope="row" className="c-name"><button type="button" className="button downloads-name" aria-expanded={row.key === selected} onClick={() => onSelect(row.key)}>
                <span className={`icon icon-size-20 ${row.place === 'absent' ? 'download-icon' : 'upToDate-icon'}`} role="img" aria-label={PLACES[row.place]} title={PLACES[row.place]}/>
                <RowName row={row} failure={failures[row.key]}/>
            </button></th>
            <td className="c-license">
                <span className="tag text sm">{row.license}</span>
                {row.use && <span className={`text sm downloads-sub${row.useIsOpen ? '' : ' text-warning'}`}>{row.use}</span>}
                {row.training && <span className="text sm downloads-sub">{row.training}</span>}
            </td>
            <td className="c-size num">{row.size}{row.sizeNote && <span className="text sm downloads-sub">{row.sizeNote}</span>}</td>
            <td className="c-action"><DownloadButton icons name={row.name} progress={commands.progress(row)} action={row.action} lock={row.lock} disabled={busy}
                onDownload={() => commands.download(row)} onChoose={() => onSelect(row.key)} onRemove={() => commands.remove(row)} onCancel={() => commands.cancel(row)}/></td>
            <td className="c-more"><IconButton icon="arrowright-icon" ariaLabel={`Details of ${row.name}`} onClick={() => onSelect(row.key)}/></td>
        </tr>)}</tbody>
    </table>;
}

const jobKey = (row: Row, file?: string) => `${row.kind}:${row.key}${file ? `:${file}` : ''}`;

export default function DownloadsList({target, library, controls, canTrash, busy, onRemove, onImport, plugins}: {
    target: DownloadsTarget; library: TrackingLibrary;
    controls: Pick<TrackingLibraryControls, 'download' | 'queue' | 'failures' | 'start' | 'cancel'>;
    canTrash: boolean; busy: boolean; onRemove: (plan: RemovalPlan | null) => void; onImport: () => void;
    /** The tab with the plugins. `count` is null while the server did not answer yet. */
    plugins: {count: number | null; content: ReactNode; openFolder: (() => void) | null};
}) {
    const {download, queue, failures, start, cancel} = controls;
    const [kind, setKind] = useState<Kind | 'plugin'>(target.kind);
    const [selected, setSelected] = useState<string | null>(target.key === null ? library.pipelines.find(item => item.is_default)?.key ?? null : target.key ?? null);
    const [filters, setFilters] = useState<Filters>(NO_FILTERS);
    const [showFilters, setShowFilters] = useState(false);
    const [sorted, setSorted] = useState(false);

    const all = Object.fromEntries(KINDS.map(item => [item, rowsOf(library, item)])) as Record<Kind, Row[]>;
    const rows = kind === 'plugin' ? [] : all[kind], {shown, hidden} = filterRows(rows, filters);
    if (sorted) shown.sort((a, b) => b.bytes - a.bytes);
    const detail = rows.find(row => row.key === selected);
    const filtered = filters.sources.length > 0 || filters.licenses.length > 0 || filters.onlyNonCommercial;

    const show = (next: Kind | 'plugin', key: string | null) => {setKind(next); setSelected(key);};
    const missing = (row: Row, file?: string) => row.kind === 'provider' ? [row.key] : file ? [file] : row.missing;
    const commands: RowCommands = {
        canTrash,
        show: (next, key) => {setFilters(NO_FILTERS); show(next, key);},
        progress: (row, file) => {
            const wants = missing(row, file), progress = wants.length ? progressOf(jobKey(row, file), wants, download, queue) : null;
            // A pipeline still offers its button while another row downloads only a part of its files.
            const coming = (id: string) => (download?.files.includes(id) ?? false) || queue.some(item => item.wants.includes(id));
            return progress && row.kind === 'pipeline' && !wants.every(coming) ? null : progress;
        },
        download: (row, file) => start({key: jobKey(row, file), wants: missing(row, file), command: () => {
            if (row.kind === 'provider') {
                forgetDeclinedOffer();
                return installExecutionProvider(row.key);
            }
            return row.kind === 'pipeline' ? downloadModelFiles(row.key) : downloadSingleFiles(missing(row, file));
        }}),
        cancel: (row, file) => cancel(jobKey(row, file)),
        remove: (row, file) => onRemove(removalPlan(library, row.kind, row.key, canTrash, file)),
    };
    const failed = Object.fromEntries(rows.flatMap(row => {
        const key = Object.keys(failures).find(item => item === jobKey(row) || item.startsWith(`${jobKey(row)}:`));
        return key ? [[row.key, failures[key]]] : [];
    }));
    const isOwnOnly = (row: Row) => {
        const plan = row.action === 'remove' && !canTrash ? removalPlan(library, row.kind, row.key, canTrash) : null;
        return plan !== null && plan.removal === null;
    };

    return <>
        <div className="downloads-bar">
            <TabbedContent activeTab={TABS.indexOf(kind)} onTabChange={index => show(TABS[index], null)}
                tabs={[...KINDS.map(item => ({label: `${KIND_LABELS[item]} ${all[item].length}`, content: null})), {label: `Plugins ${plugins.count ?? ''}`.trim(), content: null}]}/>
            {kind === 'plugin' ? <div className="flex flex-wrap items-center gap-2">
                {plugins.openFolder && <ButtonSm text="Open plugins folder" className="secondary" onClick={plugins.openFolder}/>}
                <ButtonSm text="Import DeepLabCut project…" iconClass="import-icon" className="secondary" onClick={onImport}/>
            </div> : <div className="flex flex-wrap items-center gap-2">
                <ButtonSm text="Convert your own model…" iconClass="import-icon" className="secondary" onClick={() => show('plugin', null)}/>
                <SegmentedControl size="sm" className="segmented-control-sm" options={SHOW} value={filters.show} onChange={value => setFilters({...filters, show: value as Filters['show']})}/>
                <ButtonSm text="Filters" iconClass={filtered ? 'filter-active-icon' : 'filter-icon'} className={`secondary${showFilters ? ' activated' : ''}`} onClick={() => setShowFilters(!showFilters)}/>
            </div>}
        </div>
        {kind === 'plugin' ? plugins.content : <>
        {showFilters && <DownloadsFilters rows={rows} filters={filters} onChange={setFilters}/>}
        <div className={`downloads-body${detail ? ' has-detail' : ''}`}>
            <div className="downloads-list">
                {shown.length > 0 && <DownloadsTable selected={detail?.key ?? null} failures={failed} commands={commands} busy={busy} sorted={sorted}
                    rows={shown.map(row => isOwnOnly(row) ? {...row, action: null, lock: 'Your own file'} : row)}
                    onSort={() => setSorted(!sorted)} onSelect={key => setSelected(key === selected ? null : key)}/>}
                {hidden && <div className="downloads-hidden">
                    <p className="settings-note">{hidden}</p>
                    <ButtonSm text="Show everything again" className="quaternary downloads-link" onClick={() => setFilters(NO_FILTERS)}/>
                </div>}
            </div>
            {detail && <DownloadsDetail library={library} row={detail} commands={commands} onClose={() => setSelected(null)}/>}
        </div></>}
    </>;
}
