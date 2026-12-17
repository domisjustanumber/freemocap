// Run: node src/components/realtime-processing/run-realtime-processing-tests.mjs
// The UI rules of the model file download (ADR-4YW3):
// - Under the "Skeleton detection pipeline" drop-down of `DetectorSettingRows` (realtime and posthoc), for an RTMW
//   option (ADR-KFW1), a note shows the state of the model files of the chosen pipeline, from the plan of the server. When files are absent, it shows "Model files not on
//   this system" and "Download". No code reads a reason text of skellytracker.
// - "Download" reads a fresh plan and opens "Download model files": "FreeMoCap downloads these files from <host>.
//   They stay on this system." (ADR-NDV8), one row for each absent file (tick box, file name, precision text, licence id of the
//   model, size), the total of the ticked files, "Download" and "Cancel". Each file is ticked at first. There is no
//   accept step for the licence. fp16 is "for some GPU providers" (ADR-NDV8); fp32 is "for the CPU provider". When an absent file of
//   a precision is not ticked, a line says "With these files only, a run on the CPU provider cannot start." (fp32) or
//   "... on a GPU provider cannot start." (fp16). Sizes are in MB with one decimal (1 MB = 1,000,000 bytes).
// - The note shows "Not enough free disk space for the model files." for `disk-full`, "No connection to the download
//   host." for `offline`, and the text of skellytracker for each other failure.
// - Stable controls: the note reads the plan when it opens, and when the pipeline, the server identity, the connection
//   or the end of a job changes. A late answer of an older read, start or server changes nothing. "Download" keeps its
//   label, and a failure does not disable it. A failure shows its text next to the row; the next click reads a fresh
//   plan. A running job shows "Downloading <file>: <done> MB of <total> MB" and "Cancel", or "Cancelling".
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {
    endedText, jobText, type ModelDownload, ModelFilesControl, type ModelFilesPlan, MODEL_FILES_TEXT, planRows, requestModelDownload,
    requestModelDownloadCancel, requestModelFilesPlan, tickedTotal, tickedWarnings,
} from '@/services/server/model-files';
import {ModelFilesConsent, ModelFilesRow} from './model-files-note';

const RTMW = 'rtmw-wholebody133@openmmlab-exporter';
const FP16 = 'rtmw-wholebody133-l-384_b3_fp16.onnx', FP32 = 'rtmw-wholebody133-l-384_b3_fp32.onnx';
const file = (filename: string, precision: string, bytes: number | null) =>
    ({name: `${RTMW}:${filename}`, filename, model: RTMW, size: 'l-384', precision, bytes, licence: 'Apache-2.0'});
const ABSENT: ModelFilesPlan = {rtmpose_pipeline: 'high_res', files: [file(FP16, 'fp16', 115_000_000), file(FP32, 'fp32', 229_000_000)],
    total_bytes: 344_000_000, hosts: ['huggingface.co'], no_address: [], complete: false};
const PRESENT: ModelFilesPlan = {rtmpose_pipeline: 'high_res', files: [], total_bytes: 0, hosts: [], no_address: [], complete: true};
const job = (more: Partial<ModelDownload>): ModelDownload =>
    ({rtmpose_pipeline: 'high_res', state: 'running', bytes_done: 0, downloaded: [], ...more});

test('the plan gives rows, the total of the ticked files and the warnings of a missing precision', () => {
    assert.deepEqual(planRows(ABSENT).map(row => [row.filename, row.size, row.licence, row.serves]), [
        [FP16, '115.0 MB', 'Apache-2.0', 'for some GPU providers'], [FP32, '229.0 MB', 'Apache-2.0', 'for the CPU provider']]);
    assert.equal(planRows({...ABSENT, files: [file(FP16, 'fp16', null)]})[0].size, 'not known');
    const both = ABSENT.files.map(row => row.name);
    assert.equal(tickedTotal(ABSENT, both), '344.0 MB');
    assert.equal(tickedTotal(ABSENT, [both[0]]), '115.0 MB');
    assert.deepEqual(tickedWarnings(ABSENT, both), []);
    assert.deepEqual(tickedWarnings(ABSENT, [both[0]]), [MODEL_FILES_TEXT.noCpu]);
    assert.deepEqual(tickedWarnings(ABSENT, [both[1]]), [MODEL_FILES_TEXT.noGpu]);
    assert.equal(MODEL_FILES_TEXT.noCpu, 'With these files only, a run on the CPU provider cannot start.');
});

test('the job reads as done MB of total MB with its file, Cancelling, and how it ended for this pipeline only', () => {
    assert.equal(jobText(job({bytes_done: 57_040_000, total_bytes: 344_000_000, current_file: FP16})),
        `Downloading ${FP16}: 57.0 MB of 344.0 MB`);
    assert.equal(jobText(job({bytes_done: 1_000_000})), 'Downloading: 1.0 MB');
    assert.equal(jobText(job({state: 'cancelling'})), 'Cancelling');
    assert.equal(endedText(job({state: 'failed', error: 'the download of x failed (offline): no connection'}), 'high_res'),
        'Download failed: the download of x failed (offline): no connection');
    assert.equal(endedText(job({state: 'failed', error: 'the disk has no space', error_code: 'disk-full'}), 'high_res'),
        'Download failed: Not enough free disk space for the model files.');
    assert.equal(endedText(job({state: 'failed', error: 'no connection to huggingface.co', error_code: 'offline'}), 'high_res'),
        'Download failed: No connection to the download host.');
    assert.equal(endedText(job({state: 'failed', error: 'HTTP 404 for huggingface.co', error_code: 'http-error'}), 'high_res'),
        'Download failed: HTTP 404 for huggingface.co');
    assert.equal(endedText(job({state: 'cancelled'}), 'high_res'), 'Download cancelled');
    assert.equal(endedText(job({state: 'failed', error: 'x'}), 'default'), null);
    assert.equal(endedText(job({state: 'done'}), 'high_res'), null);
});

test('the requests call their routes with the choice and the ticked names', async () => {
    const calls: {url: string; method: string; body: unknown}[] = [];
    const answers = [new Response(JSON.stringify(ABSENT)), new Response(JSON.stringify(job({})), {status: 202}),
        new Response(JSON.stringify({detail: {code: 'download-not-in-plan', message: 'These files are not files of this pipeline: x.'}}),
            {status: 409}), new Response(JSON.stringify({run: null}))];
    const request = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const call = input instanceof Request ? input : new Request(input, init);
        calls.push({url: call.url, method: call.method, body: call.method === 'POST' ? await call.json() : null});
        return answers.shift() as Response;
    }) as typeof fetch;
    assert.deepEqual(await requestModelFilesPlan('http://server', 'high_res', request), ABSENT);
    assert.equal(await requestModelDownload('http://server', 'high_res', [`${RTMW}:${FP16}`], request), null);
    assert.equal(await requestModelDownload('http://server', 'high_res', ['x'], request), 'These files are not files of this pipeline: x.');
    await requestModelDownloadCancel('http://server', request);
    assert.deepEqual(calls.map(call => [call.method, call.url, call.body]), [
        ['GET', 'http://server/freemocap/onnx/model_files?rtmpose_pipeline=high_res', null],
        ['POST', 'http://server/freemocap/onnx/model_files/download', {rtmpose_pipeline: 'high_res', files: [`${RTMW}:${FP16}`]}],
        ['POST', 'http://server/freemocap/onnx/model_files/download', {rtmpose_pipeline: 'high_res', files: ['x']}],
        ['DELETE', 'http://server/freemocap/onnx/model_files/download', null]]);
});

/** Stand-ins for the three requests: each answer waits until the test settles it. */
function fakeServer() {
    const reads: {server: string; settle: (plan: ModelFilesPlan) => void; fail: (error: Error) => void}[] = [];
    const starts: {files: readonly string[]; settle: (refusal: string | null) => void}[] = [];
    const cancels: string[] = [];
    let server = '';
    const control = new ModelFilesControl({
        plan: () => new Promise((settle, fail) => reads.push({server, settle, fail})),
        start: (_endpoint, _pipeline, files) => new Promise(settle => starts.push({files, settle})),
        cancel: async endpoint => {cancels.push(endpoint);},
    });
    const read = (key: string, open = false) => {
        server = key;
        return control.read('http://server', key, 'high_res', open);
    };
    return {control, reads, starts, cancels, read};
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const row = (control: ModelFilesControl, current: ModelDownload | null) => renderToStaticMarkup(<ModelFilesRow view={control.snapshot()}
    job={current} pipeline="high_res" onDownload={() => {}} onCancel={() => {}}/>);
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)].map(match => match[0].replace(/<[^>]+>/g, '').trim());

test('the row goes absent, dialog, start, running, done and present', async () => {
    const {control, reads, starts, cancels, read} = fakeServer();
    void read('server-1');
    reads[0].settle(ABSENT);
    await tick();
    let html = row(control, null);
    assert.ok(html.includes(MODEL_FILES_TEXT.absent));
    assert.deepEqual(buttons(html), ['Download']);
    // "Download" reads a fresh plan, then opens the dialog with every file ticked.
    void read('server-1', true);
    reads[1].settle(ABSENT);
    await tick();
    const view = control.snapshot();
    assert.deepEqual(view.ticked, ABSENT.files.map(row => row.name));
    html = renderToStaticMarkup(<ModelFilesConsent plan={ABSENT} ticked={view.ticked ?? []} onToggle={() => {}}/>);
    assert.ok(html.includes('FreeMoCap downloads these files from huggingface.co. They stay on this system.'));
    assert.ok(html.includes(FP16) && html.includes('for some GPU providers') && html.includes('for the CPU provider') && html.includes('344.0 MB'));
    control.toggle(`${RTMW}:${FP32}`);
    html = renderToStaticMarkup(<ModelFilesConsent plan={ABSENT} ticked={control.snapshot().ticked ?? []} onToggle={() => {}}/>);
    assert.ok(html.includes('115.0 MB') && html.includes(MODEL_FILES_TEXT.noCpu));
    void control.accept();
    assert.deepEqual(starts[0].files, [`${RTMW}:${FP16}`]);
    assert.equal(control.snapshot().ticked, undefined);
    starts[0].settle(null);
    await tick();
    html = row(control, job({bytes_done: 57_000_000, total_bytes: 115_000_000, current_file: FP16}));
    assert.ok(html.includes(`Downloading ${FP16}: 57.0 MB of 115.0 MB`));
    assert.deepEqual(buttons(html), ['Cancel']);
    control.cancel();
    assert.deepEqual(cancels, ['http://server']);
    html = row(control, job({state: 'cancelling'}));
    assert.ok(html.includes('Cancelling'));
    assert.deepEqual(buttons(html), []);
    // The end of the job reads the plan again: the row shows the new state.
    const done = job({state: 'done', bytes_done: 115_000_000, total_bytes: 115_000_000, downloaded: [`${RTMW}:${FP16}`]});
    void read('server-1');
    reads[2].settle(PRESENT);
    await tick();
    html = row(control, done);
    assert.ok(html.includes(MODEL_FILES_TEXT.present));
    assert.deepEqual(buttons(html), []);
});

test('a failure shows its text beside the same button, and the next click reads a fresh plan', async () => {
    const {control, reads, starts, read} = fakeServer();
    void read('server-1', true);
    reads[0].settle(ABSENT);
    await tick();
    void control.accept();
    starts[0].settle('These files are not files of this pipeline: x.');
    await tick();
    let html = row(control, null);
    assert.ok(html.includes(MODEL_FILES_TEXT.couldNotStart + 'These files are not files of this pipeline: x.'));
    assert.deepEqual(buttons(html), ['Download']);
    // A failed job of the server: its text, and the same button.
    html = row(control, job({state: 'failed', error: 'the download of x failed (offline): no connection to huggingface.co'}));
    assert.ok(html.includes('Download failed: the download of x failed (offline)'));
    assert.deepEqual(buttons(html), ['Download']);
    void read('server-1', true);
    assert.equal(reads.length, 2, 'the click reads a fresh plan');
    reads[1].settle(ABSENT);
    await tick();
    assert.equal(control.snapshot().error, undefined);
    assert.ok(control.snapshot().ticked);
    // A plan that cannot be read shows why; the button stays.
    void read('server-1');
    reads[2].fail(new Error('HTTP 500'));
    await tick();
    html = row(control, null);
    assert.ok(html.includes(MODEL_FILES_TEXT.couldNotRead + 'Error: HTTP 500'));
    assert.deepEqual(buttons(html), ['Download']);
});

test('a server restart during a job recovers from fresh messages, and late answers of the old server change nothing', async () => {
    const {control, reads, starts, read} = fakeServer();
    void read('server-1', true);
    reads[0].settle(ABSENT);
    await tick();
    void control.accept();
    const running = job({bytes_done: 10_000_000, total_bytes: 344_000_000, current_file: FP16});
    assert.ok(row(control, running).includes('Downloading'));
    // The server restarts: the new one has no job, and the row reads its plan.
    void read('server-2');
    assert.equal(control.snapshot().plan, undefined, 'no plan of the old server is shown');
    reads[1].settle(ABSENT);
    await tick();
    let html = row(control, null);
    assert.ok(html.includes(MODEL_FILES_TEXT.absent));
    assert.deepEqual(buttons(html), ['Download']);
    // The old server's refusal arrives late: obsolete.
    starts[0].settle('A model file download runs. Start again when it ends.');
    await tick();
    assert.equal(control.snapshot().error, undefined);
    // An old read answers after a newer one.
    void read('server-2');
    void read('server-3');
    reads[3].settle(PRESENT);
    await tick();
    reads[2].settle(ABSENT);
    await tick();
    assert.equal(control.snapshot().plan, PRESENT);
    html = row(control, null);
    assert.ok(!html.includes(MODEL_FILES_TEXT.absent));
});
