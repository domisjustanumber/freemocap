// The plugins in the "Tracking downloads" window. A converter plugin turns a model of the user into a pipeline (`specs/plugins/`).
import {useState} from 'react';
import ButtonSm from '@/components/ui-components/ButtonSm';
import Checkbox from '@/components/ui-components/Checkbox';
import IconButton from '@/components/ui-components/IconButton';
import SettingsSummaryChip from '@/components/common/settings-layout/settings-summary-chip';
import TrackerSettingsDialog from '@/components/mocap-setup/tracker-settings-dialog';
import {isRunning} from '@/hooks/usePlugins';
import {progressOf, type TrackingLibraryControls} from '@/hooks/useTrackingLibrary';
import {megabytes} from '@/services/server/pipeline-setup';
import {installPlugin, type Plugin, type PluginLaunch, type PluginList} from '@/services/server/plugins';
import DownloadButton from './DownloadButton';
import {ExperimentalMark, ExperimentalNote} from './ExperimentalMark';

/** Where a plugin came from. The user icon marks what the user put there, as for a pipeline. */
const ORIGINS = {
    official: {label: 'Official', icon: null, about: 'FreeMoCap downloaded it from its own list.'},
    official_by_hand: {label: 'Official, added by you', icon: 'user-icon', about: 'You copied it. Its files are equal to those in the list of FreeMoCap. FreeMoCap does not check its packages.'},
    by_hand: {label: 'Added by you', icon: 'user-icon', about: 'You copied it. FreeMoCap does not know these files.'},
} as const;

/** A plugin of a source that the user added shows its source also before the install. */
function originOf({origin, source}: Plugin) {
    if (source) return {label: 'From your source', icon: 'user-icon', about: `It comes from a source that you added: ${source}`};
    return origin && origin !== 'source' ? ORIGINS[origin] : null;
}

export const installKey = (plugin: Plugin) => `plugin:${plugin.name}`;

/** The line under the name, and whether it needs the user. */
export function statusOf(plugin: Plugin, launch: PluginLaunch | null, failure?: string): {text: string; tone: 'normal' | 'attention' | 'problem'} {
    if (launch?.name === plugin.name && isRunning(launch)) return launch.screen ? {text: 'Needs your answer', tone: 'attention'}
        : {text: launch.state === 'cancelling' ? 'Stopping…' : launch.text || 'Working…', tone: 'normal'};
    if (failure) return {text: `The install failed: ${failure}`, tone: 'problem'};
    return plugin.problem ? {text: plugin.problem, tone: 'problem'} : {text: plugin.summary, tone: 'normal'};
}

interface TabProps {
    list: PluginList; controls: Pick<TrackingLibraryControls, 'download' | 'queue' | 'failures' | 'start' | 'cancel'>;
    onLaunch: (plugin: Plugin) => void; onRemove: (plugin: Plugin) => void;
}

function Action({plugin, controls, onLaunch}: Omit<TabProps, 'list' | 'onRemove'> & {plugin: Plugin}) {
    const {download, queue, start, cancel} = controls, key = installKey(plugin);
    const progress = progressOf(key, [key], download, queue);
    if (progress) return <DownloadButton name={plugin.title} progress={progress} action={null} lock="" onDownload={() => {}} onRemove={() => {}} onCancel={() => cancel(key)}/>;
    if (plugin.ready) return <ButtonSm text="Launch" className="secondary" onClick={() => onLaunch(plugin)}/>;
    if (plugin.problem) return null;
    return <ButtonSm text="Install" iconClass="download-icon" className="secondary" onClick={() => start({key, wants: [key], command: () => installPlugin(plugin.name)})}/>;
}

function Detail({plugin, controls, onRemove, onClose}: Omit<TabProps, 'list' | 'onLaunch'> & {plugin: Plugin; onClose: () => void}) {
    const key = installKey(plugin), origin = originOf(plugin);
    const facts: [string, string][] = [
        ...(plugin.author ? [['Author', plugin.author] as [string, string]] : []), ['Version', plugin.version || 'Not known'],
        ...(origin ? [['Origin', origin.label] as [string, string]] : []),
        ...(plugin.download_bytes !== null ? [['Download', `About ${megabytes(plugin.download_bytes)}`] as [string, string]] : []),
        ...(plugin.installed_bytes !== null ? [['On disk', `About ${megabytes(plugin.installed_bytes)}`] as [string, string]] : []), ['Id', plugin.name],
    ];
    return <aside className="downloads-detail settings-layout" aria-label={`Details of ${plugin.title}`}>
        <div className="flex justify-content-space-between items-center gap-2">
            <span className="title text-white">{plugin.title}</span>
            <IconButton icon="close-icon" ariaLabel="Close details" onClick={onClose}/>
        </div>
        {plugin.summary && <p className="settings-note">{plugin.summary}</p>}
        {plugin.problem && <p className="settings-note settings-note-error">{plugin.problem}</p>}
        {plugin.experimental && <ExperimentalNote/>}
        {origin && <p className="settings-note">{origin.about}</p>}
        <h3 className="settings-group-heading">About</h3>
        <table className="pipeline-metrics-table"><tbody>{facts.map(([name, value]) =>
            <tr key={name}><td className="pipeline-metrics-row-label">{name}</td><td className={name === 'Id' ? 'downloads-id' : undefined}>{value}</td></tr>)}</tbody></table>
        {plugin.update && <div><ButtonSm text={`Update to ${plugin.update}`} className="secondary"
            onClick={() => controls.start({key, wants: [key], command: () => installPlugin(plugin.name)})}/></div>}
        {plugin.origin && <div><ButtonSm text="Remove" className="secondary" onClick={() => onRemove(plugin)}/></div>}
    </aside>;
}

export default function PluginsTab({list, controls, onLaunch, onRemove}: TabProps) {
    const [selected, setSelected] = useState<string | null>(null);
    const detail = list.plugins.find(plugin => plugin.name === selected);
    return <div className={`downloads-body${detail ? ' has-detail' : ''}`}>
        <div className="downloads-list">
            {list.plugins.length === 0 ? <p className="settings-note downloads-hidden">A plugin turns a model that you trained yourself into a pipeline.
                {' '}To add one, copy its folder into the plugins folder.</p>
                : <table className="pipeline-metrics-table downloads-table">
                    <thead><tr><th scope="col" className="c-name">Name</th><th scope="col" className="c-size">Type</th><th scope="col" className="c-size num">Size</th>
                        <th scope="col" className="c-action" aria-label="Action"/><th scope="col" className="c-more" aria-label="Details"/></tr></thead>
                    <tbody>{list.plugins.map(plugin => {
                        const status = statusOf(plugin, list.launch, controls.failures[installKey(plugin)]), origin = originOf(plugin);
                        const toggle = () => setSelected(plugin.name === selected ? null : plugin.name);
                        const place = plugin.ready ? 'Installed' : 'Not installed';
                        return <tr key={plugin.name} className={plugin.name === selected ? 'selected' : undefined}>
                            <th scope="row" className="c-name"><button type="button" className="button downloads-name" aria-expanded={plugin.name === selected} onClick={toggle}>
                                <span className={`icon icon-size-20 ${plugin.ready ? 'upToDate-icon' : 'download-icon'}`} role="img" aria-label={place} title={place}/>
                                <span className="downloads-label">
                                    <span className="flex flex-wrap items-center gap-1">
                                        <span className="text bg text-white">{plugin.title}</span>
                                        {origin?.icon && <span className={`icon icon-size-20 ${origin.icon}`} aria-hidden="true"/>}
                                        {origin && <SettingsSummaryChip tone={plugin.origin === 'official' ? 'positive' : 'quiet'} title={origin.about}>{origin.label}</SettingsSummaryChip>}
                                        {plugin.experimental && <ExperimentalMark/>}
                                        {plugin.update && <SettingsSummaryChip tone="active">Update available</SettingsSummaryChip>}
                                    </span>
                                    <span className={`text sm downloads-sub${status.tone === 'problem' ? ' text-danger' : status.tone === 'attention' ? ' text-warning' : ' truncate'}`}
                                        role={status.tone === 'normal' ? undefined : 'status'}>{status.text}</span>
                                </span>
                            </button></th>
                            <td className="c-size">{plugin.type === 'converter' ? 'Converter' : plugin.type}</td>
                            <td className="c-size num">{plugin.installed_bytes === null ? '—' : megabytes(plugin.installed_bytes)}</td>
                            <td className="c-action"><Action plugin={plugin} controls={controls} onLaunch={onLaunch}/></td>
                            <td className="c-more"><IconButton icon="arrowright-icon" ariaLabel={`Details of ${plugin.title}`} onClick={toggle}/></td>
                        </tr>;
                    })}</tbody>
                </table>}
        </div>
        {detail && <Detail plugin={detail} controls={controls} onRemove={onRemove} onClose={() => setSelected(null)}/>}
    </div>;
}

export function AllowPluginDialog({plugin, onYes, onClose}: {plugin: Plugin; onYes: () => void; onClose: () => void}) {
    return <TrackerSettingsDialog compact title={`Launch ${plugin.title}?`} onClose={onClose} footer={<>
        <ButtonSm text="Cancel" className="secondary" onClick={onClose}/>
        <ButtonSm text="Allow and launch" className="primary accent" textColor="text-white" onClick={onYes}/>
    </>}>
        <p className="settings-note">This plugin is not from FreeMoCap. {originOf(plugin)?.about}</p>
        <p className="settings-note text-warning">A plugin is a program. It can read, change and send all that you can on this computer. Launch it only when you trust the person who gave it to you.</p>
        <p className="settings-note">FreeMoCap asks again when its files change.</p>
    </TrackerSettingsDialog>;
}

export function RemovePluginDialog({plugin, onYes, onClose}: {plugin: Plugin; onYes: (withData: boolean) => void; onClose: () => void}) {
    const [withData, setWithData] = useState(false);
    return <TrackerSettingsDialog compact title={`Remove ${plugin.title}?`} onClose={onClose} footer={<>
        <ButtonSm text="Cancel" className="secondary" onClick={onClose}/>
        <ButtonSm text="Remove" className="btn-danger" textColor="text-white" onClick={() => onYes(withData)}/>
    </>}>
        <p className="settings-note">The models and pipelines that it imported stay.
            {plugin.origin !== 'official' && plugin.origin !== 'source' && ' FreeMoCap cannot download this plugin again, so keep a copy if you still need it.'}</p>
        {plugin.has_data && <Checkbox label="Also delete what it remembers, for example a sign-in" checked={withData} onChange={event => setWithData(event.target.checked)}/>}
    </TrackerSettingsDialog>;
}
