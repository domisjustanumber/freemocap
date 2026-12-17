// Run: node src/components/realtime-processing/run-realtime-processing-tests.mjs
// The "Download components" dialog and the EP drop-down (owner, 2026-12-17):
// - The dialog lists the absent model files and one row for the EP pack that skellytracker's Auto recommendation offers
//   (`add-pack`), ticked, with its name, the component that comes with it, its licence link and its size. No row when
//   there is no offer, and never an experimental EP that the recommendation offers. For an EP chosen in the drop-down,
//   the row is that EP, with the experimental text when it is in a field test.
// - The drop-down lists each EP that can run here; one that needs a download has the download icon with the name
//   "Not installed". With certify off it lists each EP that is not `unsupported`, with no check marker.
// - A choice of an EP that needs a download, an experimental EP with no download, or (certify off) an EP that failed
//   here opens a dialog first. An install applies the choice only when the server shows it done.
// - After "Download" the rows stay in place, and the size column shows each ticked row's status from the server's
//   state: the turning icon with its percentage, "Waiting", "Done" or "Failed" (as the certify tables do). When each
//   ticked item is done, the dialog's one button is the teal "Continue".
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import type {Certification, ModelDownload} from '@freemocap/client';
import {MODEL_FILES_TEXT, type ModelFilesPlan} from '@/services/server/model-files';
import {executionProviderOptions} from '@/services/server/execution-providers';
import type {ExecutionProviderOption} from '@/types/execution-provider';
import {
    allDone, COMPONENTS_TEXT, type ComponentDownloads, ComponentDownloadsBody, fileStatus, offeredProvider, providerRow, providerStatus,
} from './ComponentDownloads';
import {dialogFor} from '@/components/mocap-setup/provider-choice';
import {installOutcome} from '@/store/provider-choice';

const base = {description: '', install_hint: null, uses_gpu: true, devices: [], checks: [], source: 'pypi', catalog_status: 'ready',
    reason_code: null, download_bytes: 0, licences: [], jpeg_decoder: null};
const CPU: ExecutionProviderOption = {...base, key: 'cpu', label: 'CPU', usable: true, uses_gpu: false, state: 'builtin', installed: null};
const PACK: ExecutionProviderOption = {...base, key: 'pack-ep', label: 'Pack EP', usable: false, state: 'not_installed', installed: false,
    download_bytes: 420_000_000, licences: [{name: 'Vendor licence', url: 'https://example.org/licence'}], jpeg_decoder: 'missing'};
const TRIAL: ExecutionProviderOption = {...PACK, key: 'trial-ep', label: 'Trial EP', state: 'field_test', catalog_status: 'field-test'};
const PLAIN: ExecutionProviderOption = {...base, key: 'plain-ep', label: 'Plain EP', usable: false, state: 'field_test',
    catalog_status: 'field-test', installed: null, source: 'builtin'};
const FAILED: ExecutionProviderOption = {...base, key: 'failed-ep', label: 'Failed EP', usable: false, state: 'ready', installed: true,
    reason_code: 'quick-check-failed'};
const NONE: ExecutionProviderOption = {...base, key: 'none-ep', label: 'None EP', usable: false, state: 'unsupported', installed: false};
const offer = (ep_key: string) => ({kind: 'add-pack', ep_key, download_bytes: 1, disk_bytes: 1, licence_url: null, note: ''});

test('the dialog offers the pack of the recommendation, never an experimental one, and the chosen EP', () => {
    assert.equal(offeredProvider([CPU, PACK], [offer('pack-ep')])?.key, 'pack-ep');
    assert.equal(offeredProvider([CPU, PACK], []), undefined, 'no offer, no row');
    assert.equal(offeredProvider([CPU, TRIAL], [offer('trial-ep')]), undefined, 'never a recommended experimental EP');
    assert.equal(offeredProvider([CPU, {...PACK, state: 'ready', installed: true}], [offer('pack-ep')]), undefined, 'installed');
    assert.equal(offeredProvider([CPU, TRIAL], [], 'trial-ep')?.key, 'trial-ep', 'chosen in the drop-down');
    assert.deepEqual(providerRow(PACK), {label: 'Pack EP', includes: COMPONENTS_TEXT.includesDecoder,
        licence: {name: 'Vendor licence', url: 'https://example.org/licence'}, bytes: 420_000_000});
    assert.equal(providerRow({...PACK, jpeg_decoder: 'installed'}).includes, null);
});

const file = {name: 'yolox:yolox_fp32.onnx', filename: 'yolox_fp32.onnx', model: 'yolox', size: 'm', precision: 'fp32',
    bytes: 100_000_000, licence: 'Apache-2.0'};
const ABSENT: ModelFilesPlan = {rtmpose_pipeline: 'default', files: [file], total_bytes: 100_000_000, hosts: ['huggingface.co'],
    no_address: [], complete: false};
const nothing = () => undefined;
const downloads = (more: Partial<ComponentDownloads>): ComponentDownloads => ({
    view: {plan: ABSENT, ticked: [file.name]}, job: null, pipeline: 'default', provider: PACK, shownKey: 'pack-ep', providerTicked: true,
    started: null, certification: null, refusal: null, filesAbsent: true, hadFiles: true, shows: true, toggleFile: nothing, toggleProvider: nothing,
    download: async () => true, cancelFiles: nothing, cancelProvider: nothing, ...more});
const body = (more: Partial<ComponentDownloads>) => renderToStaticMarkup(
    <ComponentDownloadsBody downloads={downloads(more)} labelOf={key => key === 'pack-ep' ? 'Pack EP' : key}/>);
const plain = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('the files and the pack are rows of one table, ticked, with one total, and no certify text', () => {
    const html = body({});
    for (const text of [file.filename, 'Pack EP', COMPONENTS_TEXT.includesDecoder, 'Vendor licence', '420.0 MB', '520.0 MB']) {
        assert.ok(html.includes(text), text);
    }
    assert.equal((html.match(/<table/g) ?? []).length, 1);
    assert.equal((html.match(/checked=""/g) ?? []).length, 2);
    assert.doesNotMatch(plain(html), /check|certif|report/i);
    assert.doesNotMatch(html, new RegExp(COMPONENTS_TEXT.experimental));
    assert.match(body({provider: TRIAL}), new RegExp(COMPONENTS_TEXT.experimental.slice(0, 40)));
    assert.ok(!body({provider: undefined}).includes('Pack EP'), 'no offer: files only');
});

test('a running download and a running install each show their progress and cancel; each failure shows plainly', () => {
    const job: ModelDownload = {rtmpose_pipeline: 'default', state: 'running', bytes_done: 25_000_000, total_bytes: 100_000_000, downloaded: []};
    const running = {pack_run: {action: 'install', execution_provider: 'pack-ep', phase: 'download', fraction: 0.5}} as unknown as Certification;
    const html = plain(body({job, certification: running}));
    assert.match(html, /25\.0 MB of 100\.0 MB Cancel/);
    assert.match(html, /Installing Pack EP: 50% Cancel install/);
    const failed = {last_pack_result: {action: 'install', execution_provider: 'pack-ep', result: 'failed', message: 'no network'}} as unknown as Certification;
    const ended = plain(body({job: {...job, state: 'failed', error_code: 'offline'}, certification: failed}));
    assert.match(ended, /Download failed: No connection to the download host\./);
    assert.match(ended, /Install of Pack EP failed: no network/);
    const other = {last_pack_result: {action: 'install', execution_provider: 'other-ep', result: 'cancelled'}} as unknown as Certification;
    assert.doesNotMatch(plain(body({certification: other})), /Install of/, 'an old install of another EP does not show');
});

test('"Model files on this system" shows only in a dialog that had model files', () => {
    const done: ModelDownload = {rtmpose_pipeline: 'default', state: 'done', bytes_done: 1, total_bytes: 1, downloaded: []};
    const complete = {view: {plan: {...ABSENT, files: [], complete: true}, ticked: []}, job: done, filesAbsent: false};
    assert.match(plain(body(complete)), new RegExp(MODEL_FILES_TEXT.present));
    assert.doesNotMatch(plain(body({...complete, hadFiles: false})), new RegExp(MODEL_FILES_TEXT.present), 'a dialog for one EP only');
});

const second = {...file, name: 'yolox:yolox_fp16.onnx', filename: 'yolox_fp16.onnx', precision: 'fp16', bytes: 50_000_000};
const TWO: ModelFilesPlan = {...ABSENT, files: [file, second], total_bytes: 150_000_000};
const started = {plan: TWO, ticked: [file.name, second.name], provider: PACK, providerTicked: true};
const pack = (more: object) => ({pack_run: null, last_pack_result: null, ...more}) as unknown as Certification;

test('after "Download" the rows stay and the size column shows each status from the server state', () => {
    // The first file is done, the second runs at 40% of its own bytes; the pack installs at 50%.
    const job: ModelDownload = {rtmpose_pipeline: 'default', state: 'running', bytes_done: 120_000_000, total_bytes: 150_000_000,
        current_file: second.filename, downloaded: []};
    const running = {view: {plan: TWO}, job, started, certification: pack({pack_run: {action: 'install', execution_provider: 'pack-ep', fraction: 0.5}})};
    const html = body(running);
    assert.equal((html.match(/<tr>/g) ?? []).length + (html.match(/<tr /g) ?? []).length, 5, 'header, two files, the pack, total');
    assert.equal((html.match(/disabled=""/g) ?? []).length, 3, 'the tick boxes lock');
    assert.equal((html.match(/loader-icon/g) ?? []).length, 2);
    const text = plain(html);
    assert.match(text, /yolox_fp32\.onnx.*Done.*yolox_fp16\.onnx.*40%.*Pack EP.*50% Total 570\.0 MB/);
    assert.match(text, /Status/);
    assert.doesNotMatch(text, /MB of|Cancel/, 'no progress line under the table: the cancels are in the button line');
    assert.equal(allDone(downloads(running)), false);

    assert.deepEqual(fileStatus(file.name, downloads({...running, job: {...job, current_file: file.filename, bytes_done: 0}})),
        {kind: 'running', text: '0%'});
    assert.deepEqual(fileStatus(second.name, downloads({...running, job: {...job, current_file: file.filename}})),
        {kind: 'waiting', text: 'Waiting'});
    assert.equal(fileStatus(second.name, downloads({...running, started: {...started, ticked: [file.name]}})), undefined,
        'an unticked row keeps its size');
    assert.deepEqual(providerStatus(downloads({...running, certification: pack({})})), {kind: 'waiting', text: 'Waiting'});

    // Each item done: "Done" in each row, no note, and the teal "Continue".
    const doneJob: ModelDownload = {...job, state: 'done', current_file: undefined, downloaded: [file.name, second.name]};
    const done = {view: {plan: {...TWO, files: [], complete: true}}, job: doneJob, filesAbsent: false, provider: undefined, started,
        certification: pack({last_pack_result: {action: 'install', execution_provider: 'pack-ep', result: 'done'}})};
    const ended = plain(body(done));
    assert.match(ended, /yolox_fp32\.onnx.*Done.*yolox_fp16\.onnx.*Done.*Pack EP.*Done Total/);
    assert.doesNotMatch(ended, /installed|Model files on this system|Cancel/);
    assert.equal(allDone(downloads(done)), true);
    assert.equal(allDone(downloads({...done, started: {...started, providerTicked: false}})), true, 'an unticked pack does not wait');
    assert.equal(allDone(downloads({...done, started: null})), false, 'no "Download" in this window');
});

test('a failure shows "Failed" in its row and the failure text under the table; a file that arrived is done', () => {
    const failed: ModelDownload = {rtmpose_pipeline: 'default', state: 'failed', bytes_done: 100_000_000, total_bytes: 150_000_000,
        error_code: 'offline', downloaded: []};
    // The plan read after the end lists only the second file: the first one arrived.
    const more = {view: {plan: {...TWO, files: [second]}}, job: failed, started,
        certification: pack({last_pack_result: {action: 'install', execution_provider: 'pack-ep', result: 'failed', message: 'no network'}})};
    const text = plain(body(more));
    assert.match(text, /yolox_fp32\.onnx.*Done.*yolox_fp16\.onnx.*Failed.*Pack EP.*Failed Total/);
    assert.match(text, /Download failed: No connection to the download host\./);
    assert.match(text, /Install of Pack EP failed: no network/);
    assert.equal(allDone(downloads(more)), false);
});

test('the drop-down lists the EPs that can run here, with the download icon; certify off shows no marker', () => {
    const on = executionProviderOptions(null, [PACK, TRIAL, PLAIN, FAILED, NONE, CPU]);
    assert.deepEqual(on.map(option => option.value), [null, 'pack-ep', 'trial-ep', 'plain-ep', 'cpu']);
    assert.deepEqual(on[1], {label: 'Pack EP', value: 'pack-ep', iconClass: 'download-icon', iconLabel: 'Not installed'});
    assert.equal(on.find(option => option.value === 'plain-ep')?.iconClass, undefined, 'no download, no icon');
    const off = executionProviderOptions(null, [PACK, TRIAL, PLAIN, FAILED, NONE, CPU], undefined, false);
    assert.deepEqual(off.map(option => option.value), [null, 'pack-ep', 'trial-ep', 'plain-ep', 'failed-ep', 'cpu']);
    assert.ok(off.every(option => !/check/.test(option.label)));
});

test('a choice opens the dialog it needs; an install applies only when the server shows it done', () => {
    assert.equal(dialogFor(PACK, true), 'download');
    assert.equal(dialogFor(TRIAL, false), 'download');
    assert.equal(dialogFor(PLAIN, true), 'experimental');
    assert.equal(dialogFor(FAILED, false), 'failed');
    assert.equal(dialogFor(FAILED, true), null, 'certify on: the quick check, as before');
    assert.equal(dialogFor(CPU, false), null);
    const intent = {key: 'pack-ep', before: 'null', sawRun: false};
    const state = (more: object) => ({host: {}, items: [], gpu_held_by: [], pending_reports: [], ...more}) as unknown as Certification;
    assert.equal(installOutcome(intent, state({})), 'running', 'accepted, not yet in a state');
    assert.equal(installOutcome(intent, state({pack_run: {execution_provider: 'pack-ep'}})), 'running');
    const done = {action: 'install', execution_provider: 'pack-ep', result: 'done'};
    assert.equal(installOutcome({...intent, sawRun: true}, state({last_pack_result: done})), 'done');
    assert.equal(installOutcome({...intent, sawRun: true}, state({last_pack_result: {...done, result: 'cancelled'}})), 'ended');
    assert.equal(installOutcome(intent, null), 'ended', 'the server is gone: the old choice stays');
});
