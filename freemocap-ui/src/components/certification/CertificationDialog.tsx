import React, {useCallback, useEffect, useRef, useState} from 'react';
import ButtonSm from '@/components/ui-components/ButtonSm';
import IconButton from '@/components/ui-components/IconButton';
import SubactionHeader from '@/components/ui-components/SubactionHeader';
import {serverUrls} from '@/services';
import {useAppSelector} from '@/store';
import {useHandIn} from '@/hooks/useHandIn';
import {CHECK_WATCH_TEXT, useCheckWatch} from '@/hooks/useCheckWatch';
import {
    certificationButtonSuffix, cleanNote, footerActionText, leftOutLines, reportFooterAction, reportsReady, sendAndOpenLabel, submitText, CERTIFICATION_TEXT, handedIn, ISSUE_FORM_URL, issueFormProminent, issueLabel, isLocalHost,
    openCertification, outboxLine, pendingRows, pendingSummary,
} from '@/services/server/certification-hand-in';
import {START_CHECK_TEXT} from '@/services/server/start-check';
import {ReportMarkdown} from './ReportMarkdown';
import {StartCheckSection} from './StartCheckSection';
import {FullBenchmarkSection} from './FullBenchmarkSection';

/** The button after the Streaming and Playback tabs, clear of the pages' toolbars at the right: a fixed label with a suffix from the server state (25). */
export function CertificationButton() {
    const {isConnected, certification} = useAppSelector(state => state.connection);
    const suffix = certificationButtonSuffix(certification, !isLocalHost(serverUrls.getHost()));
    // Dimmed to the inactive tab colour (5.8:1); the quaternary rule colours its label with --color-text-primary, so a class has no effect.
    return <div style={isConnected ? undefined : {'--color-text-primary': 'var(--color-text-muted)'} as React.CSSProperties}>
        <ButtonSm text={suffix ? `${CERTIFICATION_TEXT.button} ${suffix}` : CERTIFICATION_TEXT.button} buttonType="quaternary"
                  onClick={openCertification}/>
    </div>;
}

const link = (url: string, text: string) => <a href={url} target="_blank" rel="noreferrer">{text}</a>;

/**
 * The Certification dialog (decision 26, the SettingsModal pattern; the owner's notes of 2026-11-20): the title, the
 * start check's table with its run and cancel, and the reports to hand in: the list of pending reports, "View reports"
 * (the exact file) under it, the note, "Save file and open issue form", the hand-ins already made and the kept files, and
 * the full benchmark, offered once the start check is not required. Once the app is not locked, the footer has "Do not
 * send + Continue" and "Send reports + Continue" while reports wait to be sent, else only "Continue"; Continue closes the
 * dialog, which opens FreeMoCap after a start check (the owner's mockup and notes of 2026-12-10, ADR-D2XS). Everything shown comes
 * from the current server state and the answers to this window's requests; no label changes with history and no working
 * button is greyed out. `required` (the server's `start_required`, decision 14, or a running full benchmark): the dialog
 * has no dismiss and no overlay; the layout locks the rest of the app (ADR-X7JD).
 * During a check the dialog shows what the user needs (ADR-X7JD, ADR-3YWF), from what this window observes now:
 * - running: the turning icon of the running row, while the run of the server state changes;
 * - hung: connected, and the run did not change for 180 s. A line says so, and the icon stops turning;
 * - failed: the row's result from the server;
 * - server stopped: the connection is lost, and the last state before the loss had a running check. A line says so,
 *   and the icon stops turning until the state clears (at the first new try of the connection, after 5 s).
 * Each line tells the way out: close the app, start it again and try again. Progress or a new connection clears it;
 * no line gates a request. A single check that runs longer than 180 s with no progress shows "hung" until its
 * progress comes.
 */
export function CertificationDialog({open, onClose, required = false}: {open: boolean; onClose: () => void; required?: boolean}) {
    const {isConnected, serverPid, certification} = useAppSelector(state => state.connection);
    const alarm = useCheckWatch(certification?.run, isConnected);
    const endpoint = serverUrls.getHttpUrl();
    const handIn = useHandIn(endpoint, `${endpoint}:${serverPid}:${isConnected}`, open, certification);
    const {list, view, message} = handIn;
    // The report pop-up: opened by "View reports", or by the send's issue-form fallback; closed for this file only.
    const [reportAsked, setReportAsked] = useState(false);
    const [closedView, setClosedView] = useState<typeof handIn.shownView>(null);
    const viewButton = useRef<HTMLSpanElement>(null);
    const shown = handIn.shownView;
    const showReport = Boolean(shown && shown !== closedView && (reportAsked || message?.offerIssueForm));
    const closeReport = useCallback(() => {
        setReportAsked(false);
        setClosedView(shown);
        viewButton.current?.querySelector('button')?.focus();
    }, [shown]);

    // "Sent!" shows for 1.5 s, then the pop-ups close so the app is in view; the timer goes with the dialog.
    const {phase, clearPhase} = handIn;
    useEffect(() => {
        if (phase !== 'sent') return;
        const timer = setTimeout(() => { clearPhase(); setReportAsked(false); setClosedView(shown); if (!required) onClose(); }, 1500);
        return () => clearTimeout(timer);
    }, [phase, clearPhase, shown, required, onClose]);

    useEffect(() => {
        if (!open || (required && !showReport)) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            if (showReport) closeReport(); else onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [open, onClose, required, showReport, closeReport]);

    // Required: focus starts inside the pop-up (the rest of the app is inert, so Tab cycles within it).
    const dialogRef = useRef<HTMLDivElement>(null);
    useEffect(() => { if (open && required) dialogRef.current?.focus(); }, [open, required]);

    if (!open) return null;
    const pending = certification?.pending_reports ?? [];
    const prominent = issueFormProminent(list, message, view);
    const ready = reportsReady(certification);
    const sharing = ready && pending.length > 0;
    // The send's "Sent!" stays in sight until the dialog closes, also once the server lists nothing pending.
    const offer = sharing || phase !== 'idle';
    const footer = shown ? reportFooterAction(list, shown.file, message, pending.length) : null;
    const section = 'flex flex-col gap-2 bg-secondary p-2 br-1';

    return <>
        {!required && <div className="pos-fixed inset-0 bg-surface-overlay" style={{zIndex: 999}} onClick={onClose}/>}
        {/* Anchored at a fixed top, so the one step when the reports appear grows downward and nothing above moves. */}
        <Centred zIndex={1000} top block={required}>
        <div className="settings-modal bg-primary border-1 border-black elevated-sharp p-1 flex flex-col br-2" role="dialog" ref={dialogRef} tabIndex={-1}
             aria-label={CERTIFICATION_TEXT.title} style={{...UNTRANSFORMED, width: 560, outline: 'none', overflowY: 'hidden'}}>
            {/* Only the body scrolls (the dialog stops at 80vh), between the title and the footer: a sticky footer in the
                padded box let the scrolled content show in the padding under it. */}
            <div className="flex flex-col p-2 gap-2 bg-middark br-1" style={{minHeight: 0}}>
                <div className="flex justify-content-space-between items-center">
                    <SubactionHeader text={CERTIFICATION_TEXT.title}/>
                    {!required && <IconButton icon="close-icon" onClick={onClose}/>}
                </div>
                <div className="flex flex-col gap-2" style={{minHeight: 0, overflowY: 'auto'}}>
                <p className="text sm text-white">{certification?.start_required ? START_CHECK_TEXT.required : START_CHECK_TEXT.optional}</p>
                {alarm && <p className="text sm settings-note-error" role="alert">
                    {alarm === 'hung' ? CHECK_WATCH_TEXT.hung : CHECK_WATCH_TEXT.serverStopped}</p>}

                <StartCheckSection frozen={alarm !== null}/>

                <div className={section}>
                    <SubactionHeader text={<strong>{CERTIFICATION_TEXT.reports}</strong>} className="text-white"/>
                    {!ready && <p className="text sm text-gray">{CERTIFICATION_TEXT.resultsLater}</p>}
                    {ready && !pending.length && <p className="text sm text-gray">{CERTIFICATION_TEXT.nothingPending}</p>}
                    {sharing && <>
                        <p className="text sm text-white">{pendingSummary(pending)}</p>
                        <ul className="text sm text-gray">
                            {pendingRows(pending, list).map(row => <li key={row.report_id}>{row.text}</li>)}
                        </ul>
                        <span ref={viewButton} className="flex flex-row">
                            <ButtonSm text={CERTIFICATION_TEXT.viewReports} buttonType="secondary" onClick={() => {
                                setReportAsked(true);
                                setClosedView(null);
                                handIn.viewReport();
                            }}/>
                        </span>
                        <label className="text sm text-gray flex flex-col gap-1">
                            {CERTIFICATION_TEXT.noteLabel}
                            <textarea className="setting-text-input" rows={3} maxLength={2000} value={handIn.note}
                                      onChange={event => handIn.setNote(event.target.value)}/>
                        </label>
                        {/* The field keeps what was typed (no caret jumps); the preview shows what the file will hold. */}
                        <p className="text sm text-darkgray">{CERTIFICATION_TEXT.privacy}</p>
                        <p className="text sm text-darkgray">{CERTIFICATION_TEXT.noteKept}</p>
                        {cleanNote(handIn.note) !== handIn.note && <p className="text sm text-gray" style={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>
                            {CERTIFICATION_TEXT.noteCleaned}{cleanNote(handIn.note)}</p>}
                    </>}
                    {message && <p className={`text sm ${message.error ? 'settings-note-error' : 'text-white'}`} role="status">
                        {message.text}{message.issueUrl && <>: {link(message.issueUrl, message.issueUrl)}</>}</p>}
                    {shown && leftOutLines(shown.file).map(line => <p key={line} className="text sm settings-note-error">{line}</p>)}
                    {view && !showReport && message?.offerIssueForm && <div className="flex flex-row">
                        <ButtonSm text={CERTIFICATION_TEXT.issueForm} textColor="text-white" className="primary accent" onClick={handIn.issueForm}/>
                    </div>}
                    {list?.outbox.map(entry => <div key={entry.sha256} className="settings-note">
                        <span>{outboxLine(entry)}</span>
                    </div>)}
                    {handedIn(list).map(group => <div key={group.issueUrl ?? 'opened'} className="settings-note">
                        <span>{group.issueUrl ? <>Shared as {link(group.issueUrl, issueLabel(group.issueUrl))}</>
                            : <>{CERTIFICATION_TEXT.issueFormOpened} ({link(ISSUE_FORM_URL, CERTIFICATION_TEXT.openIssueFormAgain)})</>}
                            {' '}· {group.reportIds.length} report{group.reportIds.length === 1 ? '' : 's'}</span>
                    </div>)}
                </div>

                {/* Offered once the start check is not required; the server refuses a start until it passed. */}
                {certification && !certification.start_required && <FullBenchmarkSection frozen={alarm !== null}/>}
                </div>

                {/* Outside the scrolling body, so Continue stays in sight. None while the app is locked (the start check is
                    required, also after a cancel, or a full benchmark runs): the server does not release the app then. */}
                {!required && <div className="flex flex-row gap-2 bg-middark pt-1" style={{justifyContent: 'flex-end', flexShrink: 0}}>
                    {offer ? <>
                        {/* "Do not send": the pending reports stay pending, and a kept file of theirs is deleted so nothing is retried. */}
                        {/* Not while a send is in flight: its answer would race the mark. */}
                        <ButtonSm text={CERTIFICATION_TEXT.doNotSendContinue} buttonType="secondary" disabled={phase === 'submitting'} onClick={() => {
                            if (pending.length) handIn.notSent(pending.map(report => report.report_id));
                            onClose();
                        }}/>
                        {/* Closes only after the send is accepted ("Sent!", then the timer above); a failure stays here with its message. */}
                        <SendButton phase={phase} text={submitText(phase, CERTIFICATION_TEXT.sendReportsContinue)} className={prominent ? '' : 'primary accent'}
                                    buttonType={prominent ? 'secondary' : ''} onClick={() => { setClosedView(null); handIn.submit(); }}/>
                    </> : <ButtonSm text={CERTIFICATION_TEXT.continue} textColor="text-white" className="primary accent" onClick={onClose}/>}
                </div>}
            </div>
        </div>
        </Centred>

        {showReport && shown && <>
            <div className="pos-fixed inset-0 bg-surface-overlay" style={{zIndex: 1001}} onClick={closeReport}/>
            <Centred zIndex={1002}>
            <div className="settings-modal bg-primary border-1 border-black elevated-sharp p-1 flex flex-col br-2" role="dialog"
                 aria-label={CERTIFICATION_TEXT.viewReports} style={{...UNTRANSFORMED, width: 800, maxHeight: '90vh', overflowY: 'hidden'}}>
                {/* Only the report body scrolls, between the header and the footer: a sticky footer in the padded box let
                    the scrolled report show in the padding under it. */}
                <div className="flex flex-col p-2 gap-2 bg-middark br-1" style={{minHeight: 0}}>
                    <div className="flex justify-content-space-between items-center">
                        <p className="text sm text-gray">{shown.file.file_name} ({shown.file.size_bytes} bytes)</p>
                        <IconButton icon="close-icon" onClick={closeReport}/>
                    </div>
                    {/* The exact file the server returned, read as Markdown; never rebuilt here. */}
                    <div style={{minHeight: 0, overflowY: 'auto'}}><ReportMarkdown text={shown.file.content}/></div>
                    {/* Footer: the answer line (reserved, so nothing jumps), then Close left and the action right. */}
                    <div className="flex flex-col gap-1 bg-middark pt-1" style={{flexShrink: 0}}>
                        {footer && <div>
                            <p className="text sm text-white"><strong>{CERTIFICATION_TEXT.reports}</strong></p>
                            <p className="text sm text-gray">{footerActionText(footer, pending.length)}</p>
                        </div>}
                        {leftOutLines(shown.file).map(line => <p key={line} className="text sm settings-note-error">{line}</p>)}
                        <p className={`text sm ${message?.error ? 'settings-note-error' : 'text-white'}`} role="status" style={{minHeight: '3em'}}>
                            {message ? <>{message.text}{message.issueUrl && <>: {link(message.issueUrl, message.issueUrl)}</>}</>
                                : footer === 'issue-form' ? (list?.relay_enabled === false ? CERTIFICATION_TEXT.relayNotSetUp
                                    : !shown.file.fits_relay ? CERTIFICATION_TEXT.tooLarge : '') : ''}</p>
                        <div className="flex flex-row gap-2" style={{justifyContent: 'space-between'}}>
                            <ButtonSm text={CERTIFICATION_TEXT.doNotSend} buttonType="secondary" textColor="text-white" onClick={() => {
                                closeReport();
                                if (!required) onClose();
                            }}/>
                            {footer === 'submit' && <SendButton phase={phase} text={submitText(phase, sendAndOpenLabel(pending.length))} className="primary accent"
                                                                buttonType="" onClick={handIn.submit}/>}
                            {footer === 'issue-form' && <ButtonSm text={CERTIFICATION_TEXT.issueForm} textColor="text-white"
                                                                  className="primary accent" onClick={handIn.issueForm}/>}
                        </div>
                    </div>
                </div>
            </div>
            </Centred>
        </>}
    </>;
}

/** The single send action's button: grey (the secondary style), busy and not clickable with the turning icon while the
 * send is in flight, and grey on "Sent!"; teal only while it is clickable (ADR-2CC2). */
const SendButton = ({phase, text, className, buttonType, onClick}: {phase: string; text: string; className: string; buttonType: string;
                     onClick: () => void}) =>
    <span className="certify-busy" aria-busy={phase === 'submitting'}>
        <ButtonSm text={text} textColor="text-white" className={phase === 'idle' ? className : ''} buttonType={phase === 'idle' ? buttonType : 'secondary'}
                  disabled={phase !== 'idle'} iconClass={phase === 'submitting' ? 'loader-icon' : ''} onClick={onClick}/>
    </span>;

/** The settings-modal centres itself with translate(-50%, -50%), which puts the text on half pixels (blurred) whenever
 * the height or the display scale makes the half odd; these dialogs are centred by a flex layer instead. */
const UNTRANSFORMED: React.CSSProperties = {position: 'relative', top: 'auto', left: 'auto', transform: 'none', maxWidth: 'calc(100vw - 32px)',
    minWidth: 0, pointerEvents: 'auto'};
// `block`: the layer takes every pointer event over the whole window, so nothing behind the dialog can be clicked.
const Centred = ({zIndex, top = false, block = false, children}: {zIndex: number; top?: boolean; block?: boolean; children: React.ReactNode}) =>
    <div className={`pos-fixed inset-0 flex justify-center ${top ? '' : 'items-center'}`}
         style={{zIndex, pointerEvents: block ? 'auto' : 'none', ...(block ? {backgroundColor: 'rgba(0, 0, 0, 0.5)'} : {}),
             ...(top ? {alignItems: 'flex-start', paddingTop: '10vh'} : {})}}>{children}</div>;
