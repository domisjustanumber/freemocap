import {useEffect, useRef, useState} from 'react';
import ButtonSm from '@/components/ui-components/ButtonSm';
import Checkbox from '@/components/ui-components/Checkbox';
import SubactionHeader from '@/components/ui-components/SubactionHeader';
import {ModelFilesConsent} from '@/components/mocap-setup/model-files-note';
import {serverUrls} from '@/services';
import {useAppSelector} from '@/store';
import {packProgressText} from '@/services/server/ep-packs';
import {isActive, jobText} from '@/services/server/model-files';
import {
    answerLines, DOWNLOAD_PROMPT_TEXT, type DownloadPrompt, hasItems, initialTicks, requestDownloadPrompt, requestDownloadPromptAnswer,
} from '@/services/server/download-prompt';
import './certification-sections.css';

type Local = {key: string; prompt?: DownloadPrompt; pack?: boolean; files?: string[]; error?: string; lines?: string[]; sending?: boolean};

/**
 * The download prompt of the first start (ADR-4RXT, skellytracker ADR-S4T7 item 8), on top of the Certification dialog:
 * the EP pack and the model files of the default setup, each with a tick box (ticked when it opens), its size, its
 * source and its licence. "Download selected" records the answer and starts each ticked download; "Not now" records a
 * decline. The server shows the prompt again only for a new release or a new GPU. After the answer, the section shows the
 * progress of the downloads it started and any refusal, until the dialog closes. The prompt belongs to one server identity.
 */
export function DownloadPromptSection() {
    const {isConnected, serverPid, certification, modelDownload} = useAppSelector(state => state.connection);
    const endpoint = serverUrls.getHttpUrl();
    const serverKey = `${endpoint}:${serverPid}:${isConnected}`;
    const due = certification?.download_prompt === true;
    const [local, setLocal] = useState<Local>({key: serverKey});
    const current = useRef(serverKey);
    current.current = serverKey;
    const mine = local.key === serverKey ? local : {key: serverKey} as Local;

    useEffect(() => {
        if (!isConnected || !due) return;
        requestDownloadPrompt(endpoint)
            .then(prompt => setLocal(previous => previous.key === serverKey && previous.prompt ? previous
                : {key: serverKey, prompt, ...initialTicks(prompt)}))
            .catch((error: unknown) => setLocal({key: serverKey, error: DOWNLOAD_PROMPT_TEXT.couldNotRead + String(error)}));
    }, [endpoint, serverKey, isConnected, due]);

    const answered = mine.lines !== undefined;
    const prompt = mine.prompt;
    const packRun = certification?.pack_run;
    const packLabel = prompt?.pack?.name ?? packRun?.execution_provider ?? '';
    const progress = answered ? [
        packRun && packRun.execution_provider === prompt?.pack?.execution_provider ? packProgressText(packRun, packLabel) : null,
        modelDownload && isActive(modelDownload) ? jobText(modelDownload) : null,
    ].filter((line): line is string => Boolean(line)) : [];
    if (!answered && !(due && prompt && hasItems(prompt)) && !mine.error) return null;
    if (answered && !mine.lines?.length && !progress.length) return null;

    const send = (accept: boolean) => {
        if (!prompt || mine.sending) return;
        const key = serverKey;
        const pack = accept && mine.pack && prompt.pack ? prompt.pack.execution_provider : null;
        const files = accept ? mine.files ?? [] : [];
        setLocal({...mine, sending: true});
        requestDownloadPromptAnswer(endpoint, pack, files)
            .then(answer => { if (current.current === key) setLocal({...mine, sending: false, lines: answerLines(answer)}); })
            .catch((error: unknown) => {
                if (current.current === key) setLocal({...mine, sending: false, error: DOWNLOAD_PROMPT_TEXT.couldNotSave + String(error)});
            });
    };
    const toggle = (name: string) => setLocal({...mine, files: mine.files?.includes(name)
        ? mine.files.filter(other => other !== name) : [...(mine.files ?? []), name]});

    return <div className="modal-section download-prompt" aria-label={DOWNLOAD_PROMPT_TEXT.title}>
        <SubactionHeader text={<strong>{DOWNLOAD_PROMPT_TEXT.title}</strong>} className="text-white"/>
        {!answered && prompt && <>
            <p className="text sm text-white">{DOWNLOAD_PROMPT_TEXT.intro}</p>
            {prompt.pack && <div className="flex flex-col gap-1">
                <p className="text sm text-white"><strong>{DOWNLOAD_PROMPT_TEXT.pack}</strong></p>
                <Checkbox label={DOWNLOAD_PROMPT_TEXT.packRow(prompt.pack)} checked={mine.pack === true}
                          onChange={() => setLocal({...mine, pack: !mine.pack})}/>
                {prompt.pack.hosts.length > 0 && <p className="text sm text-gray">{DOWNLOAD_PROMPT_TEXT.from(prompt.pack.hosts)}</p>}
                {prompt.pack.licences.length > 0 && <p className="text sm text-gray">{DOWNLOAD_PROMPT_TEXT.licence}
                    {prompt.pack.licences.map((licence, index) => <span key={licence.url}>{index > 0 && ', '}
                        <a href={licence.url} target="_blank" rel="noreferrer">{licence.name}</a></span>)}</p>}
                <p className="text sm text-darkgray">{DOWNLOAD_PROMPT_TEXT.packCheck}</p>
            </div>}
            {prompt.models.files.length > 0 && <div className="flex flex-col gap-1">
                <p className="text sm text-white"><strong>{DOWNLOAD_PROMPT_TEXT.models}</strong></p>
                <ModelFilesConsent plan={prompt.models} ticked={mine.files ?? []} onToggle={toggle}/>
            </div>}
            <div className="flex flex-row gap-2">
                <ButtonSm text={mine.sending ? DOWNLOAD_PROMPT_TEXT.sending : DOWNLOAD_PROMPT_TEXT.download} textColor="text-white"
                          className="primary accent" disabled={mine.sending} onClick={() => send(true)}/>
                <ButtonSm text={DOWNLOAD_PROMPT_TEXT.notNow} buttonType="secondary" disabled={mine.sending} onClick={() => send(false)}/>
            </div>
        </>}
        {progress.map(line => <p key={line} className="text sm text-white" role="status">{line}</p>)}
        {mine.lines?.map(line => <p key={line} className="text sm settings-note-error">{line}</p>)}
        {mine.error && <p className="text sm settings-note-error" role="alert">{mine.error}</p>}
    </div>;
}
