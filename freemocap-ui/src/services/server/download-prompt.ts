import {createHttpClient} from '@freemocap/client/http';
import type {components} from '@freemocap/client';
import {describeError} from '@/store/slices/thunk-helpers';
import {formatBytes} from './ep-packs';

export type DownloadPrompt = components['schemas']['DownloadPrompt'];
export type DownloadPromptAnswer = components['schemas']['DownloadPromptAnswer'];
export type PromptPack = components['schemas']['PromptPack'];

/** Every text of the download prompt of the first start (ADR-4RXT), in one place. */
export const DOWNLOAD_PROMPT_TEXT = {
    title: 'Downloads for this system',
    intro: 'FreeMoCap can download these files now. Nothing downloads until you choose. You can download each of them later '
        + 'from the execution provider setting and the pipeline settings.',
    pack: 'Execution provider pack',
    packRow: (pack: PromptPack) => `${pack.name}: download ${formatBytes(pack.download_bytes)}, ${formatBytes(pack.disk_bytes)} on disk`,
    from: (hosts: readonly string[]) => `From ${hosts.join(', ')}`,
    licence: 'Licence: ',
    packCheck: 'After the install, FreeMoCap checks the provider on your GPU when it has no pass yet.',
    models: 'Model files of the default pipeline',
    download: 'Download selected',
    notNow: 'Not now',
    sending: 'Saving your answer',
    couldNotSave: 'Could not save your answer: ',
    couldNotRead: 'Could not read the downloads: ',
    packNotStarted: 'The provider pack install did not start: ',
    modelsNotStarted: 'The model file download did not start: ',
    later: 'You can start it again from the execution provider setting or the pipeline settings.',
} as const;

/** The refusals of the answer, one sentence each; nothing when each ticked download started. */
export function answerLines(answer: DownloadPromptAnswer): string[] {
    const lines: string[] = [];
    if (answer.pack && answer.pack.code !== 'started') {
        lines.push(DOWNLOAD_PROMPT_TEXT.packNotStarted + (answer.pack.message ?? answer.pack.code));
    }
    if (answer.models && answer.models.code !== 'started') {
        lines.push(DOWNLOAD_PROMPT_TEXT.modelsNotStarted + (answer.models.message ?? answer.models.code));
    }
    return lines.length ? [...lines, DOWNLOAD_PROMPT_TEXT.later] : lines;
}

/** What the prompt ticks when it opens: each offered item (the user unticks what they do not want). */
export function initialTicks(prompt: DownloadPrompt): {pack: boolean; files: string[]} {
    return {pack: prompt.pack !== null && prompt.pack !== undefined, files: prompt.models.files.map(file => file.name)};
}

/** True when the prompt has something to show. */
export const hasItems = (prompt: DownloadPrompt): boolean => Boolean(prompt.pack) || prompt.models.files.length > 0;

export async function requestDownloadPrompt(baseUrl: string, request: typeof fetch = fetch): Promise<DownloadPrompt> {
    const response = await createHttpClient({baseUrl, fetch: request}).responses
        .get_download_prompt_freemocap_certify_download_prompt_get({});
    if (!response.ok) throw new Error(describeError(await response.json().catch(() => null)) || `HTTP ${response.status}`);
    return response.json();
}

/** Record the answer and start the ticked downloads. Nothing ticked is "Not now". */
export async function requestDownloadPromptAnswer(baseUrl: string, executionProvider: string | null, files: readonly string[],
    request: typeof fetch = fetch): Promise<DownloadPromptAnswer> {
    const response = await createHttpClient({baseUrl, fetch: request}).responses
        .answer_download_prompt_freemocap_certify_download_prompt_post({body: {execution_provider: executionProvider, model_files: [...files]}});
    if (!response.ok) throw new Error(describeError(await response.json().catch(() => null)) || `HTTP ${response.status}`);
    return response.json();
}
