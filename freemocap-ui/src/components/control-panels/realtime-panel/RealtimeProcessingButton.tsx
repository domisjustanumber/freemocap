import {useId} from 'react';
import {useRealtimeStartup} from '@/hooks/useRealtimeStartup';
import {useAppSelector} from '@/store/hooks';
import {realtimeIndication} from '@/services/server/realtime-progress';

// busy: a request of this client is open and the server reports no start yet
// stopped: a camera change stopped it, which is not a failure (ADR-C1H1)
const ICON = {starting: 'loader-icon', busy: 'loader-icon', running: 'live-active-icon', failed: 'stop-alert-icon',
    stopped: 'stop-icon', off: 'live-icon'};
const STATUS = {starting: 'Starting', busy: 'Waiting for the server', running: 'Running', failed: 'Failed',
    stopped: 'Stopped: the cameras changed', off: 'Off'};

/** Stable toggle. Its state is the server's current observation (ADR-M6VA); only an outstanding request affects its
 *  operation. Green only when the server reports the start complete. */
export function RealtimeProcessingButton({connected, loading, onToggle}: {
    connected: boolean; loading: boolean; onToggle: () => void;
}) {
    const startup = useRealtimeStartup();
    const observed = useAppSelector(state => realtimeIndication(state.pipelines.realtimeTasks, state.connection.realtimePipelines));
    const state = observed !== 'starting' && (loading || startup.pending) ? 'busy' : observed;
    const statusId = useId();
    // the description is outside the button, so the text of the button stays its label
    return <><button type="button"
        className={`button sm br-1 flex items-center gap-1 realtime-processing-button ${state === 'running' ? 'activated' : 'secondary'}`}
        style={{border: '1px solid var(--color-border-control)'}}
        aria-label="Real-time processing" title="Real-time processing" aria-pressed={connected}
        aria-busy={state === 'starting' || state === 'busy'} aria-describedby={statusId}
        onClick={startup.pending ? startup.stop : onToggle}>
        <span aria-hidden className={`icon icon-size-20 ${ICON[state]}`}/>
        <p className="text sm realtime-processing-label">Real-time processing</p>
    </button><span id={statusId} hidden>{STATUS[state]}</span></>;
}
