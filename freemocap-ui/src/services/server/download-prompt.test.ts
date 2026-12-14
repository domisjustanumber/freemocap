// Bundled by tools/test-sdk-integration.mjs, then node --test.
// The download prompt of the first start (ADR-4RXT): its ticks, its texts and the requests it sends.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
    answerLines, DOWNLOAD_PROMPT_TEXT, type DownloadPrompt, hasItems, initialTicks, requestDownloadPrompt, requestDownloadPromptAnswer,
} from './download-prompt';

const models = {rtmpose_pipeline: 'default' as const, files: [{name: 'rtmw:a.onnx', filename: 'a.onnx', model: 'rtmw', size: 'l',
    precision: 'fp16', bytes: 100_000_000, licence: 'Apache-2.0'}], total_bytes: 100_000_000, hosts: ['huggingface.co'],
    no_address: [], complete: false};
const pack = {execution_provider: 'gpu-ep', name: 'CUDA', download_bytes: 900_000_000, disk_bytes: 2_100_000_000, hosts: ['pypi.org'],
    licences: [{name: 'NVIDIA', url: 'https://example.invalid/nvidia'}]};
const prompt: DownloadPrompt = {due: true, pack, models};

test('the prompt opens with each offered item ticked, and has items only when it offers one', () => {
    assert.deepEqual(initialTicks(prompt), {pack: true, files: ['rtmw:a.onnx']});
    assert.deepEqual(initialTicks({...prompt, pack: null}), {pack: false, files: ['rtmw:a.onnx']});
    assert.equal(hasItems(prompt), true);
    assert.equal(hasItems({...prompt, pack: null, models: {...models, files: [], complete: true}}), false);
    assert.equal(DOWNLOAD_PROMPT_TEXT.packRow(pack), 'CUDA: download 900 MB, 2.1 GB on disk');
});

test('a refused start shows its reason and where to start it again; started downloads show nothing', () => {
    assert.deepEqual(answerLines({answer: 'accepted', pack: {code: 'started', message: null}, models: {code: 'started', message: null}}), []);
    assert.deepEqual(answerLines({answer: 'declined', pack: null, models: null}), []);
    assert.deepEqual(answerLines({answer: 'accepted', pack: {code: 'pipelines-running', message: 'Work runs.'}, models: null}),
        [DOWNLOAD_PROMPT_TEXT.packNotStarted + 'Work runs.', DOWNLOAD_PROMPT_TEXT.later]);
});

test('the requests read the prompt and send the ticked items', async () => {
    const sent: {url: string; method: string; body: unknown}[] = [];
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = input instanceof Request ? input : new Request(input, init);
        sent.push({url: request.url, method: request.method, body: request.method === 'POST' ? await request.json() : null});
        return new Response(JSON.stringify(request.method === 'GET' ? prompt : {answer: 'accepted', pack: null, models: null}),
            {status: 200, headers: {'Content-Type': 'application/json'}});
    }) as typeof fetch;
    assert.deepEqual(await requestDownloadPrompt('http://h:1', fetcher), prompt);
    await requestDownloadPromptAnswer('http://h:1', 'gpu-ep', ['rtmw:a.onnx'], fetcher);
    assert.deepEqual(sent.map(item => [item.method, new URL(item.url).pathname]),
        [['GET', '/freemocap/certify/download_prompt'], ['POST', '/freemocap/certify/download_prompt']]);
    assert.deepEqual(sent[1].body, {execution_provider: 'gpu-ep', model_files: ['rtmw:a.onnx']});
});
