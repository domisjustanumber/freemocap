import {useId} from 'react';
import {Tooltip} from '@skellycam/style';
import {useRealtimeStartup} from '@/hooks/useRealtimeStartup';
import {useAppSelector} from '@/store/hooks';
import {CAMERAS_CHANGED_TEXT, realtimeIndication} from '@/services/server/realtime-progress';

// busy: a request of this client is open and the server reports no start yet
// stopped: a camera change stopped it, which is not a failure (ADR-C1H1); it shows the idle icon (ADR-P2FR)
const ICON = {starting: 'loader-icon', busy: 'loader-icon', running: 'live-active-icon', failed: 'stop-alert-icon',
    stopped: 'live-icon', off: 'live-icon'};
const STATUS = {starting: 'Starting', busy: 'Waiting for the server', running: 'Running', failed: 'Failed',
    stopped: CAMERAS_CHANGED_TEXT, off: 'Off'};

/** Stable toggle. Its state is the server's current observation (ADR-M6VA); only an outstanding request affects its
 *  operation. Green only when the server reports the start complete. */
export function RealtimeProcessingButton({connected, loading, onToggle}: {
    connected: boolean; loading: boolean; onToggle: () => void;
}) {
    const startup = useRealtimeStartup();
    const observed = useAppSelector(state => realtimeIndication(state.pipelines.realtimeTasks, state.connection.realtimePipelines));
    const state = observed !== 'starting' && (loading || startup.pending) ? 'busy' : observed;
    // A string, so that the selector result stays the same between equal snapshots.
    const providers = useAppSelector(state => {
        const eps = state.connection.realtimePipelines.filter(p => p.alive).flatMap(p => p.execution_providers ?? []);
        return {short: [...new Set(eps.map(ep => ep.short_name))].join(' + '),
            full: [...new Set(eps.map(ep => ep.label))].join(' + ')};
    }, (a, b) => a.short === b.short && a.full === b.full);
    const running = state === 'running';
    const shown = running ? providers.short : '', full = running ? providers.full : '';
    const statusId = useId();
    // the description is outside the button, so the text of the button stays its label
    return <><button type="button"
        className={`button sm br-1 flex items-center gap-1 toolbar-button realtime-processing-button ${state === 'running' ? 'activated' : 'secondary'}`}
        aria-label="Real-time processing" title="Real-time processing" aria-pressed={connected}
        aria-busy={state === 'starting' || state === 'busy'} aria-describedby={statusId}
        onClick={startup.pending ? startup.stop : onToggle}>
        <span aria-hidden className={`icon icon-size-20 ${ICON[state]}`}/>
        <p className="text md realtime-processing-label">Real-time processing</p>
        {shown && <span aria-hidden className="chip outline realtime-ep-chip">
            {shown}<Tooltip text={`The tracking models run on ${full}`}/>
        </span>}
    </button><span id={statusId} hidden>{STATUS[state]}{full && ` on ${full}`}</span></>;
}
