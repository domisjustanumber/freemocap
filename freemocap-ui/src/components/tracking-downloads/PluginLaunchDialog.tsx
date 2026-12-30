// One launch of a plugin. The server holds the launch, so this window can close and open again while the plugin works.
import {useEffect, useState} from 'react';
import ButtonSm from '@/components/ui-components/ButtonSm';
import TrackerSettingsDialog from '@/components/mocap-setup/tracker-settings-dialog';
import {isRunning} from '@/hooks/usePlugins';
import {answerPlugin, cancelPlugin, requestPluginPicture, type PluginLaunch, type PluginScreen} from '@/services/server/plugins';
import PluginForm from './PluginForm';
import {answersOf, draftOf} from './plugin-form';

const ENDED = {imported: 'The import is done.', nothing: 'The plugin ended and imported nothing.', cancelled: 'You stopped the plugin. It imported nothing.', failed: 'The plugin failed.'};
type Run = (command: () => Promise<unknown>) => Promise<boolean>;

/** The answers live here, so they are gone with the screen. That matters for a password. */
function Screen({screen, run}: {screen: PluginScreen; run: Run}) {
    const [draft, setDraft] = useState(() => draftOf(screen));
    const [sending, setSending] = useState(false);
    const send = () => {
        setSending(true);
        void run(() => answerPlugin(screen.number, answersOf(screen, draft))).finally(() => setSending(false));
    };
    return <form className="downloads-plugin-form" onSubmit={event => {event.preventDefault(); send();}}>
        <PluginForm screen={screen} draft={draft} onChange={setDraft}/>
        <div className="downloads-plugin-next"><ButtonSm text="Next" className="primary accent" textColor="text-white" disabled={sending} onClick={send}/></div>
    </form>;
}

function Picture({number, title}: {number: number; title: string}) {
    const [address, setAddress] = useState<string | null>(null);
    useEffect(() => {
        let gone = false;
        requestPluginPicture(number).then(picture => {if (!gone) setAddress(picture.address);}, () => {}); // the title still shows
        return () => {gone = true;};
    }, [number]);
    return <figure className="downloads-plugin-picture">{address && <img src={address} alt={title || 'A picture of the plugin'}/>}<figcaption className="text sm downloads-sub">{title}</figcaption></figure>;
}

export default function PluginLaunchDialog({launch, error, run, onShow, onClose}: {
    launch: PluginLaunch; error: string | null; run: Run;
    /** Show the new pipeline in the list. */
    onShow: (() => void) | null; onClose: () => void;
}) {
    const running = isRunning(launch), {screen} = launch;
    const title = screen && typeof screen.form.title === 'string' ? `${launch.title}: ${screen.form.title}` : launch.title;
    return <TrackerSettingsDialog compact title={title} className="downloads-plugin-dialog" onClose={onClose} footer={<>
        {running && <ButtonSm text={launch.state === 'cancelling' ? 'Stopping…' : 'Stop the plugin'} className="quaternary" onClick={() => void run(cancelPlugin)}/>}
        {onShow && launch.state === 'imported' && <ButtonSm text="Show the pipeline" className="secondary" onClick={onShow}/>}
        <ButtonSm text="Close" className="secondary" onClick={onClose}/>
    </>}>
        {!running && <p className={`settings-note downloads-plugin-end${launch.state === 'failed' ? ' settings-note-error' : ''}`} role={launch.state === 'failed' ? 'alert' : 'status'}>
            {launch.message || ENDED[launch.state as keyof typeof ENDED]}</p>}
        {launch.state === 'failed' && <p className="settings-note">The log of the plugin: {launch.log}</p>}
        {launch.notices.map((notice, index) => <p key={index} className="settings-note">{notice}</p>)}
        {launch.address && <p className="settings-note"><a href={launch.address} target="_blank" rel="noreferrer">Open {new URL(launch.address).host} in your browser</a></p>}
        {launch.pictures.map((picture, index) => <Picture key={index} number={index} title={picture}/>)}
        {screen && <Screen key={screen.number} screen={screen} run={run}/>}
        {running && !screen && <div role="status">
            <p className="settings-note">{launch.state === 'cancelling' ? 'Stopping…' : launch.text || 'Working…'}</p>
            <div className="update-progress-track progress-track-sm"><div className="update-progress-fill progress-fill-sm" style={{width: `${Math.round(100 * (launch.fraction ?? 0))}%`}}/></div>
            <p className="settings-note">You can close this window. The plugin goes on.</p>
        </div>}
        {error && <p className="settings-note settings-note-error" role="alert">{error}</p>}
    </TrackerSettingsDialog>;
}
