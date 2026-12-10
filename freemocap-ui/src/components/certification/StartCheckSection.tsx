import React, {useCallback, useEffect, useRef, useState} from 'react';
import ButtonSm from '@/components/ui-components/ButtonSm';
import SubactionHeader from '@/components/ui-components/SubactionHeader';
import {serverUrls} from '@/services';
import {useAppSelector} from '@/store';
import {PAUSED} from '@/hooks/useCheckWatch';
import {QUICK_CHECK_TEXT, quickCheckProgressText, requestQuickCheckCancel} from '@/services/server/execution-providers';
import {CERTIFICATION_TEXT} from '@/services/server/certification-hand-in';
import {
    type PackagePlan, planDetail, requestStartCheck, requestStartCheckPlan, START_CHECK_PACKAGES, START_CHECK_TEXT, startCheckRowStatus,
    statusColour,
} from '@/services/server/start-check';

/**
 * The start check in the Certification dialog (decisions 14, 17, 27): a table with one row per package (its plan and
 * its status: waiting, running with a moving icon, done, pass in green, warning in yellow, fail in red, cancelled, not run), the running check's
 * progress, the server's refusal of this window's start, "Run quick checks" and "Cancel checks". The table's rows and
 * the message lines keep their place whatever the state, so the dialog does not jump. The plan and the refusal belong
 * to one server identity; the rest is the server's current state. While the server reports a quick-level run, or this
 * window's start request waits for its answer, the start button reads "Running..." and is disabled and grey. With no run it reads "Run quick checks": teal while the server sends
 * no start result of this session (or a cancelled one), else grey and still clickable (ADR-2CC2). No refusal or other
 * client history changes it. Cancel is hidden (its space kept) while nothing runs. `frozen`: the check is hung or the server stopped, and the moving
 * icon stops (ADR-3YWF).
 */
export function StartCheckSection({frozen = false}: {frozen?: boolean}) {
    const {isConnected, serverPid, certification} = useAppSelector(state => state.connection);
    const blenderExePath = useAppSelector(state => state.blender.blenderExePath);
    const endpoint = serverUrls.getHttpUrl();
    const serverKey = `${endpoint}:${serverPid}:${isConnected}`;
    const [local, setLocal] = useState<{key: string; plans?: PackagePlan[]; planError?: string; refusal?: string}>({key: serverKey});
    const current = useRef(serverKey);
    current.current = serverKey;
    const mine = local.key === serverKey ? local : {key: serverKey};

    useEffect(() => {
        if (!isConnected) return;
        const controller = new AbortController();
        requestStartCheckPlan(endpoint, controller.signal)
            .then(plans => setLocal(previous => ({...(previous.key === serverKey ? previous : {key: serverKey}), plans})))
            .catch(error => controller.signal.aborted
                || setLocal(previous => ({...(previous.key === serverKey ? previous : {key: serverKey}), planError: String(error)})));
        return () => controller.abort();
    }, [endpoint, serverKey, isConnected]);

    // This window's start request in flight: a second click before the server answers is ignored (ADR-2CC2). A pending
    // request, not a saved result: it clears when the request settles.
    const starting = useRef(false);
    const [inFlight, setInFlight] = useState(false);
    const fullRun = useRef(false);
    fullRun.current = certification?.run?.level === 'full';
    const run = useCallback(async () => {
        if (starting.current) return;
        starting.current = true;
        setInFlight(true);
        const key = serverKey;
        setLocal(previous => ({...(previous.key === key ? previous : {key}), refusal: undefined}));
        const answer = await requestStartCheck(endpoint, fetch, blenderExePath).catch(error => ({code: undefined, text: String(error)}));
        starting.current = false;
        setInFlight(false);
        // A refusal because a quick-level check already runs (a click before its run showed) is not shown: the run shows.
        // The refusal of a running full benchmark (the same code) shows.
        const refusal = answer && !(answer.code === 'quick-check-running' && !fullRun.current) ? answer.text : undefined;
        if (current.current === key) setLocal(previous => ({...(previous.key === key ? previous : {key}), refusal}));
    }, [endpoint, serverKey, blenderExePath]);

    const running = certification?.run?.level === 'quick' ? certification.run : undefined;  // the full benchmark has its own section
    const results = certification?.start_results ?? [];
    // A quick check ended in this server session; a cancelled one counts as not run (ADR-2CC2).
    const ran = results.length > 0 && !results.some(result => result.result === 'not-run' && result.reason === 'cancelled');
    const packages = mine.plans?.map(plan => plan.package) ?? [...START_CHECK_PACKAGES];
    const statuses = startCheckRowStatus(packages, running, results, certification?.start_required === true);
    const detail = (name: string) => {
        const plan = mine.plans?.find(item => item.package === name);
        return plan ? planDetail(plan) : mine.planError ? START_CHECK_TEXT.couldNotReadPlan + mine.planError : START_CHECK_TEXT.loadingPlan;
    };
    const cell = {padding: '4px 6px', height: 36, verticalAlign: 'middle' as const};

    return <div className="flex flex-col gap-2 bg-secondary p-2 br-1">
        <SubactionHeader text={START_CHECK_TEXT.heading} className="text-gray"/>
        <table className="certify-table text sm" style={{width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse'}}>
            <thead>
            <tr className="text-darkgray" style={{textAlign: 'left'}}>
                <th style={{...cell, width: '24%', height: 'auto'}}>Package</th>
                <th style={{...cell, width: '38%', height: 'auto'}}>Estimated time</th>
                <th style={{...cell, height: 'auto'}}>Status</th>
            </tr>
            </thead>
            <tbody>
            {packages.map((name, index) => {
                const status = statuses[index];
                return <tr key={name} className="border-1" title={mine.plans?.find(item => item.package === name)?.checks.join(', ')}>
                    <td style={cell} className="text-white">{name}</td>
                    <td style={cell} className="text-gray">{detail(name)}</td>
                    <td style={cell} role="status">
                        <span className="flex flex-row items-center gap-1">
                            {status.kind === 'running' && <span className="icon loader-icon icon-size-20" role="img" aria-label="Running"
                                                                   style={frozen ? PAUSED : undefined}/>}
                            <span {...statusColour(status.kind, status.kind === 'running' ? 'text-white' : 'text-gray')}>{status.text}</span>
                        </span>
                    </td>
                </tr>;
            })}
            </tbody>
        </table>
        <p className="text sm text-gray">{START_CHECK_TEXT.cameras}</p>
        <div className="flex flex-row gap-2">
            {/* Grey (the secondary style of "Cancel checks") and disabled while a quick run is reported or this window's start
                request is in flight; grey and clickable once a quick check ended in this server session; teal before. */}
            {running || inFlight ? <ButtonSm text={CERTIFICATION_TEXT.runningQuickChecks} buttonType="secondary" disabled/>
                : ran ? <ButtonSm text={CERTIFICATION_TEXT.runQuickChecks} buttonType="secondary" onClick={run}/>
                    : <ButtonSm text={CERTIFICATION_TEXT.runQuickChecks} textColor="text-white" className="primary accent" onClick={run}/>}
            <span style={{visibility: running ? 'visible' : 'hidden'}}>
                <ButtonSm text={CERTIFICATION_TEXT.cancelChecks} buttonType="secondary" onClick={() =>
                    requestQuickCheckCancel(endpoint).catch(error => console.warn("Could not cancel the quick check:", error))}/>
            </span>
            {/* One line beside the buttons (truncated, full text as its title), so nothing sits between them and the next section. */}
            <p className="text sm" style={{flex: 1, minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', alignSelf: 'center'}}
               title={mine.refusal ? QUICK_CHECK_TEXT.couldNotStart + mine.refusal : undefined}>
                {mine.refusal ? <span className="settings-note-error" role="alert">{QUICK_CHECK_TEXT.couldNotStart}{mine.refusal}</span>
                    // An EP pair's check is not in the table; the start check's progress is in its status cells.
                    : running?.items.length ? <span className="text-gray">{quickCheckProgressText(running, certification?.items)}</span> : null}
            </p>
        </div>
    </div>;
}
