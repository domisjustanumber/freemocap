// Run: node src/components/realtime-processing/run-realtime-processing-tests.mjs
// The model files in the first-start window (ADR-F46B): above the quick check, only while a file of the default pipeline
// is absent, a download runs, or a download of this server session ended.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import type {ModelDownload} from '@freemocap/client';
import {MODEL_FILES_TEXT, type ModelFilesPlan, type ModelFilesView} from '@/services/server/model-files';
import {FirstStartModelFilesView} from './FirstStartModelFiles';

const file = {name: 'yolox:yolox_fp32.onnx', filename: 'yolox_fp32.onnx', model: 'yolox', size: 'm', precision: 'fp32',
    bytes: 100_000_000, licence: 'Apache-2.0'};
const ABSENT: ModelFilesPlan = {rtmpose_pipeline: 'default', files: [file], total_bytes: 100_000_000, hosts: ['huggingface.co'],
    no_address: [], complete: false};
const PRESENT: ModelFilesPlan = {...ABSENT, files: [], total_bytes: 0, hosts: [], complete: true};
const job = (more: Partial<ModelDownload>): ModelDownload =>
    ({rtmpose_pipeline: 'default', state: 'running', bytes_done: 0, downloaded: [], ...more});
const nothing = () => undefined;
const html = (view: ModelFilesView, running: ModelDownload | null = null) => renderToStaticMarkup(
    <FirstStartModelFilesView view={view} job={running} onToggle={nothing} onDownload={nothing} onAsk={nothing} onCancel={nothing}/>);

test('nothing shows before the plan arrives and when each file is on this system', () => {
    assert.equal(html({}), '');
    assert.equal(html({plan: PRESENT, ticked: []}), '');
});

test('absent files show the source, the size and Download with no extra click', () => {
    const shown = html({plan: ABSENT, ticked: [file.name]});
    for (const text of ['huggingface.co', file.filename, '100.0 MB', MODEL_FILES_TEXT.download]) assert.ok(shown.includes(text), text);
});

test('a running download shows its progress and Cancel in place of the files', () => {
    const shown = html({plan: ABSENT, ticked: [file.name]}, job({bytes_done: 25_000_000, total_bytes: 100_000_000}));
    assert.ok(shown.includes('25.0 MB of 100.0 MB') && shown.includes(MODEL_FILES_TEXT.cancel));
    assert.ok(!shown.includes('huggingface.co'));
});

test('a failed download says why and offers Download again; a refused start keeps Download', () => {
    const failed = html({plan: ABSENT, ticked: [file.name]}, job({state: 'failed', error_code: 'offline'}));
    assert.ok(failed.includes(MODEL_FILES_TEXT.offline) && failed.includes(`>${MODEL_FILES_TEXT.download}<`));
    const refused = html({plan: ABSENT, error: 'Download could not start: busy'});
    assert.ok(refused.includes('busy') && refused.includes(MODEL_FILES_TEXT.absent) && refused.includes(`>${MODEL_FILES_TEXT.download}<`));
});

test('after the download the window says that the files are on this system', () => {
    assert.ok(html({plan: PRESENT, ticked: []}, job({state: 'done'})).includes(MODEL_FILES_TEXT.present));
});
