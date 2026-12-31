import {useState} from 'react';
import ButtonSm from '@/components/ui-components/ButtonSm';
import SettingRow from '@/components/common/settings-layout/setting-row';
import SettingToggleSwitch from '@/components/common/settings-layout/setting-toggle-switch';
import TrackerSettingsDialog from '@/components/mocap-setup/tracker-settings-dialog';
import {addPluginSource, changePluginSource, removePluginSource, type PluginList} from '@/services/server/plugins';
import {addSource, changeSource, checkForNew, removeSource, setSourcesOnline, type TrackingLibrary} from '@/services/server/tracking-library';

const ONLINE_INFO = {
    title: 'Online pipeline repositories',
    text: <>
        <p>FreeMoCap looks in its own repositories, and in those that you add, for new pipelines, models and plugins.</p>
        <p><strong>Off</strong>: it looks in none of them. You can still download the built-in pipelines, and the plugins of the last list.</p>
    </>,
};
const shortName = (address: string) => address.replace('https://huggingface.co/', '').replace('https://', '');

interface Source {name: string; address: string; experimental: boolean; enabled: boolean}
interface TableProps {
    title: string; addressLabel: string; placeholder: string; sources: Source[]; online: boolean;
    /** Run a command, then look for what is new. */
    change: (command: () => Promise<void>, look: boolean) => Promise<boolean>;
    add: (address: string, experimental: boolean) => Promise<void>;
    update: (name: string, change: {experimental?: boolean; enabled?: boolean}) => Promise<void>;
    remove: (name: string) => Promise<void>;
}

function SourceTable({title, addressLabel, placeholder, sources, online, change, add, update, remove}: TableProps) {
    const [address, setAddress] = useState('');
    const [experimental, setExperimental] = useState(false);
    // A source that comes in shows what it has at once, or why it did not answer.
    const submit = () => void change(async () => {
        await add(address, experimental);
        setAddress('');
        setExperimental(false);
    }, true);
    return <table className="pipeline-metrics-table downloads-sources" aria-label={title}>
        <thead><tr><th scope="col">{title}</th><th scope="col" className="c-exp">Experimental</th><th scope="col" className="c-on">On</th><th scope="col" className="c-x" aria-label="Remove"/></tr></thead>
        <tbody>
            {sources.map(source => <tr key={source.name}>
                <td className="text-white truncate" title={source.address}>{shortName(source.address)}</td>
                <td className="c-exp"><SettingToggleSwitch label={`${shortName(source.address)} is experimental`} isToggled={source.experimental}
                    onToggle={value => void change(() => update(source.name, {experimental: value}), false)}/></td>
                <td className="c-on"><SettingToggleSwitch label={`Look in ${shortName(source.address)}`} isToggled={source.enabled} disabled={!online && source.address.startsWith('https://')}
                    onToggle={value => void change(() => update(source.name, {enabled: value}), value)}/></td>
                <td className="c-x"><button type="button" className="downloads-x" title="Remove" aria-label={`Remove ${shortName(source.address)}`}
                    onClick={() => void change(() => remove(source.name), false)}>×</button></td>
            </tr>)}
            {!sources.length && <tr><td colSpan={4} className="pipeline-metrics-help">None added yet.</td></tr>}
        </tbody>
        <tfoot><tr>
            <td><input className="setting-text-input" type="text" aria-label={addressLabel} placeholder={placeholder}
                value={address} onChange={event => setAddress(event.target.value)} onKeyDown={event => {if (event.key === 'Enter') submit();}}/></td>
            <td className="c-exp"><SettingToggleSwitch label={`The new source of ${title.toLowerCase()} is experimental`} isToggled={experimental} onToggle={setExperimental}/></td>
            <td colSpan={2} className="c-x"><ButtonSm text="Add" className="setting-action-button" textColor="text-white" onClick={submit}/></td>
        </tr></tfoot>
    </table>;
}

/** The online sources of the user. Those of FreeMoCap cannot change, so they do not show here. */
export default function OnlineSourcesDialog({library, plugins, error, run, onClose}: {
    library: TrackingLibrary; plugins: PluginList | null; error: string | null; run: (command: () => Promise<unknown>) => Promise<boolean>; onClose: () => void;
}) {
    const [checking, setChecking] = useState(false);
    const change = async (command: () => Promise<void>, look: boolean) => {
        if (!await run(command)) return false;
        if (!look) return true;
        setChecking(true);
        const found = await run(async () => {
            const {error: problem} = await checkForNew();
            if (problem) throw new Error(problem);
        });
        setChecking(false);
        return found;
    };
    const skipped = [...library.skipped_sources, ...plugins?.skipped_sources ?? []];
    return <TrackerSettingsDialog compact title="Online sources" className="downloads-sources-dialog" onClose={onClose}
        footer={<ButtonSm text="Close" className="secondary" onClick={onClose}/>}>
        <SettingRow promoted label="Enable online pipeline repositories" info={ONLINE_INFO}
            control={<SettingToggleSwitch label="Enable online pipeline repositories" isToggled={library.online}
                onToggle={enabled => void change(() => setSourcesOnline(enabled), enabled)}/>}/>
        <SourceTable title="Pipelines and models" addressLabel="Address of a Hugging Face repository to add" placeholder="https://huggingface.co/owner/name"
            sources={library.sources} online={library.online} change={(command, look) => change(command, look && library.online)} add={addSource} update={changeSource} remove={removeSource}/>
        {plugins && <>
            <SourceTable title="Plugins" addressLabel="Address of a plugin list to add" placeholder="https://… or a folder with plugins.json"
                sources={plugins.sources} online={library.online} change={change} add={addPluginSource} update={changePluginSource} remove={removePluginSource}/>
            <p className="settings-note">A plugin is a program that can do all that you can on this computer. Add only a source that you trust.</p>
        </>}
        {checking && <p className="settings-note" role="status">Looking for new pipelines, models and plugins…</p>}
        {error && <p className="settings-note settings-note-error" role="alert">{error}</p>}
        {skipped.length > 0 && <p className="settings-note">FreeMoCap now has its own source with the name {skipped.join(', ')}, so it does not use yours.</p>}
    </TrackerSettingsDialog>;
}
