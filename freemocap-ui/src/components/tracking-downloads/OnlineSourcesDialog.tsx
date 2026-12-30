import {useState} from 'react';
import ButtonSm from '@/components/ui-components/ButtonSm';
import SettingRow from '@/components/common/settings-layout/setting-row';
import SettingToggleSwitch from '@/components/common/settings-layout/setting-toggle-switch';
import TrackerSettingsDialog from '@/components/mocap-setup/tracker-settings-dialog';
import {addSource, changeSource, checkForNew, removeSource, setSourcesOnline, type TrackingLibrary} from '@/services/server/tracking-library';

const ONLINE_INFO = {
    title: 'Online pipeline repositories',
    text: <>
        <p>FreeMoCap looks in its own repositories, and in those that you add, for new pipelines and models. It also gets the list of plugins.</p>
        <p><strong>Off</strong>: it looks in none of them, and the list of plugins stays as it is. You can still download the built-in pipelines.</p>
    </>,
};
const shortName = (address: string) => address.replace('https://huggingface.co/', '');

/** The online repositories of the user. Those of FreeMoCap cannot change, so they do not show here. */
export default function OnlineSourcesDialog({library, error, run, onClose}: {
    library: TrackingLibrary; error: string | null; run: (command: () => Promise<unknown>) => Promise<boolean>; onClose: () => void;
}) {
    const [address, setAddress] = useState('');
    const [experimental, setExperimental] = useState(false);
    const [checking, setChecking] = useState(false);
    // A repository that comes in shows its pipelines at once, or why it did not answer.
    const change = async (command: () => Promise<void>, look: boolean) => {
        if (!await run(command) || !look) return;
        setChecking(true);
        await run(async () => {
            const {error: problem} = await checkForNew();
            if (problem) throw new Error(problem);
        });
        setChecking(false);
    };
    const add = () => void change(async () => {
        await addSource(address, experimental);
        setAddress('');
        setExperimental(false);
    }, library.online);
    return <TrackerSettingsDialog compact title="Online sources" className="downloads-sources-dialog" onClose={onClose}
        footer={<ButtonSm text="Close" className="secondary" onClick={onClose}/>}>
        <SettingRow promoted label="Enable online pipeline repositories" info={ONLINE_INFO}
            control={<SettingToggleSwitch label="Enable online pipeline repositories" isToggled={library.online}
                onToggle={enabled => void change(() => setSourcesOnline(enabled), enabled)}/>}/>
        <table className="pipeline-metrics-table downloads-sources">
            <thead><tr><th scope="col">Source</th><th scope="col" className="c-exp">Experimental</th><th scope="col" className="c-on">On</th><th scope="col" className="c-x" aria-label="Remove"/></tr></thead>
            <tbody>
                {library.sources.map(source => <tr key={source.name}>
                    <td className="text-white truncate" title={source.address}>{shortName(source.address)}</td>
                    <td className="c-exp"><SettingToggleSwitch label={`${shortName(source.address)} is experimental`} isToggled={source.experimental}
                        onToggle={value => void run(() => changeSource(source.name, {experimental: value}))}/></td>
                    <td className="c-on"><SettingToggleSwitch label={`Look online in ${shortName(source.address)}`} isToggled={source.enabled} disabled={!library.online}
                        onToggle={value => void change(() => changeSource(source.name, {enabled: value}), value)}/></td>
                    <td className="c-x"><button type="button" className="downloads-x" title="Remove" aria-label={`Remove ${shortName(source.address)}`}
                        onClick={() => void run(() => removeSource(source.name))}>×</button></td>
                </tr>)}
                {!library.sources.length && <tr><td colSpan={4} className="pipeline-metrics-help">None added yet.</td></tr>}
            </tbody>
            <tfoot><tr>
                <td><input className="setting-text-input" type="text" aria-label="Address of a Hugging Face repository to add" placeholder="https://huggingface.co/owner/name"
                    value={address} onChange={event => setAddress(event.target.value)} onKeyDown={event => {if (event.key === 'Enter') add();}}/></td>
                <td className="c-exp"><SettingToggleSwitch label="The new source is experimental" isToggled={experimental} onToggle={setExperimental}/></td>
                <td colSpan={2} className="c-x"><ButtonSm text="Add" className="setting-action-button" textColor="text-white" onClick={add}/></td>
            </tr></tfoot>
        </table>
        {checking && <p className="settings-note" role="status">Looking for new pipelines and models…</p>}
        {error && <p className="settings-note settings-note-error" role="alert">{error}</p>}
        {library.skipped_sources.length > 0 && <p className="settings-note">FreeMoCap now has its own source with the name {library.skipped_sources.join(', ')}, so it does not use yours.</p>}
    </TrackerSettingsDialog>;
}
