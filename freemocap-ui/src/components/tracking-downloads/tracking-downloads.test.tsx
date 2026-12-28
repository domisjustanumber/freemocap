// Run: node src/components/realtime-processing/run-realtime-processing-tests.mjs
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {notRemoved, progressOf} from '@/hooks/useTrackingLibrary';
import type {PipelineDownload} from '@/services/server/pipeline-setup';
import type {LibraryFile, LibraryModel, LibraryPipeline, TrackingLibrary} from '@/services/server/tracking-library';
import DownloadsFilters from './DownloadsFilters';
import {filterRows, licenseMode, licenseNote, NO_FILTERS, removalPlan, converterRemoval, isImported, rowsOf, storageOf, withLicenseMode} from './library-view';
import {choicesFor, importRequest} from './DeepLabCutImportDialog';
import DownloadsList from './DownloadsList';

type Terms = LibraryModel['commercial_use'];
const license = (id: string, terms: Terms) => ({id, parts: [{id, terms}], url: `https://licenses.example/${id}`, terms});
const file = (model: string, size: string, precision: string, more: Partial<LibraryFile> = {}): LibraryFile => ({
    id: `${model}:${size}-${precision}`, filename: `${size}-${precision}.onnx`, size, precision, bytes: precision === 'fp16' ? 50e6 : 100e6, place: null,
    downloadable: true, path: `/data/downloads/models/${model}/${size}-${precision}.onnx`, ...more,
});
const model = (id: string, sizes: string[], more: Partial<LibraryModel> = {}): LibraryModel => ({
    id, name: id.toUpperCase(), version: '1.0.0', finds: ['keypoint_detector'], point_count: 133, source: 'skellytracker', channel: 'builtin', made_by_user: false,
    experimental: false, problem: null, files: sizes.flatMap(size => [file(id, size, 'fp16'), file(id, size, 'fp32')]),
    license: {model: license('Apache-2.0', 'allowed'), datasets: [{name: 'Lab images', use: 'training', license: license('CC-BY-NC-4.0', 'not-allowed'), note: null}], training_note: null},
    commercial_use: 'allowed', training: 'non-commercial', used_by: [], own_file: null, ...more,
});
const pipeline = (key: string, uses: [string, string][], more: Partial<LibraryPipeline> = {}): LibraryPipeline => ({
    key, name: key, description: `The ${key} pipeline.`, version: '1.0.0', source: 'skellytracker', channel: 'builtin', is_default: false, made_by_user: false,
    experimental: false, problem: null, files: uses.flatMap(([id, size]) => [`${id}:${size}-fp16`, `${id}:${size}-fp32`]), models: uses.map(([id]) => id),
    ready: false, removes: [], shares: [], own_file: null, commercial_use: 'allowed', training: 'non-commercial', ...more,
});
const LIBRARY: TrackingLibrary = {
    pipelines: [pipeline('Standard', [['box', 'm'], ['body', 'l']], {is_default: true}), pipeline('High-res', [['box', 'm'], ['body', 'xl']])],
    models: [model('box', ['m']), model('body', ['l', 'xl'])],
    execution_providers: [
        {key: 'cuda', label: 'CUDA', description: 'NVIDIA cards.', experimental: false, installed: false, place: null, download_bytes: 1e9, disk_bytes: 0, version: null, licenses: [], reason: null},
        {key: 'cpu', label: 'CPU', description: 'Each computer.', experimental: false, installed: null, place: null, download_bytes: 0, disk_bytes: 0, version: null, licenses: [], reason: null},
    ],
    deeplabcut_converter: {installed: false, reason: null, download_bytes: 350e6, disk_bytes: 1.4e9}, sources: [], skipped_sources: [], online: true,
};
/** The library with these files on the computer. The server decides `ready`, `removes` and `shares`. */
const having = (places: Record<string, LibraryFile['place']>, pipelines: Record<string, Partial<LibraryPipeline>> = {}): TrackingLibrary => ({
    ...LIBRARY, pipelines: LIBRARY.pipelines.map(item => ({...item, ...pipelines[item.key]})),
    models: LIBRARY.models.map(item => ({...item, files: item.files.map(one => ({...one, place: places[one.id] ?? null}))})),
});
const BOX = {'box:m-fp16': 'downloaded', 'box:m-fp32': 'downloaded'} as const;
const BODY = {'body:l-fp16': 'downloaded', 'body:l-fp32': 'downloaded'} as const;
const job = (more: Partial<PipelineDownload>): PipelineDownload => ({
    kind: 'model_files', name: 'Standard', state: 'running', phase: 'download', bytes_done: 30, bytes_total: 100, error: null, files: ['box:m-fp16'], ...more,
});
type Controls = Parameters<typeof DownloadsList>[0]['controls'];
const page = (library: TrackingLibrary, more: Partial<Controls> = {}, target: Parameters<typeof DownloadsList>[0]['target'] = {kind: 'pipeline'}) => renderToStaticMarkup(
    <DownloadsList target={target} library={library} canTrash busy={false} onRemove={() => {}} onImport={() => {}}
        controls={{download: null, queue: [], failures: {}, start: () => {}, cancel: () => {}, ...more}}/>);

test('a pipeline that is absent offers its download with the size of each precision, and a ready one offers its removal', () => {
    const [absent] = rowsOf(LIBRARY, 'pipeline');
    assert.deepEqual([absent.place, absent.action, absent.size, absent.missing.length], ['absent', 'download', '300 MB', 4]);
    assert.deepEqual([absent.license, absent.use, absent.training], ['Apache-2.0', 'Commercial use allowed', 'Trained on non-commercial data']);
    const [ready, other] = rowsOf(having({...BOX, ...BODY}, {Standard: {ready: true}}), 'pipeline');
    assert.deepEqual([ready.place, ready.action, ready.size], ['here', 'remove', '300 MB']);
    assert.deepEqual([other.place, other.action], ['absent', 'download']);
});

test('a pipeline with one precision can run, and says which one', () => {
    const [row] = rowsOf(having({'box:m-fp16': 'downloaded', 'body:l-fp16': 'downloaded'}, {Standard: {ready: true}}), 'pipeline');
    assert.deepEqual([row.place, row.size, row.sizeNote, row.missing], ['part', '100 MB', 'FP16 only', ['box:m-fp32', 'body:l-fp32']]);
});

test('the files of the installer are locked, and a file with no address has no download', () => {
    const bundled = having({'box:m-fp16': 'bundled', 'box:m-fp32': 'bundled', 'body:l-fp16': 'bundled', 'body:l-fp32': 'bundled'}, {Standard: {ready: true}});
    assert.deepEqual([rowsOf(bundled, 'pipeline')[0].action, rowsOf(bundled, 'pipeline')[0].lock], [null, 'Bundled']);
    assert.deepEqual([rowsOf(bundled, 'model')[0].action, rowsOf(bundled, 'model')[0].lock], [null, 'Bundled']);
    const offline = {...LIBRARY, models: LIBRARY.models.map(item => ({...item, files: item.files.map(one => ({...one, downloadable: false}))}))};
    assert.deepEqual(rowsOf(offline, 'pipeline').concat(rowsOf(offline, 'model')).map(row => row.lock), Array(4).fill('Not available'));
});

test('a model with more sizes asks for one, and an execution provider without a download is built in', () => {
    assert.deepEqual(rowsOf(LIBRARY, 'model').map(row => row.action), ['download', 'choose']);
    assert.deepEqual(rowsOf(LIBRARY, 'provider').map(row => [row.action, row.size, row.lock]), [['download', '1.0 GB', 'Bundled'], [null, 'No download', 'Built in']]);
});

test('the license filter counts the training data until the user says no', () => {
    const rows = rowsOf(LIBRARY, 'pipeline');
    const open = withLicenseMode(rows, NO_FILTERS, 'open');
    assert.equal(licenseMode(rows, open), 'open');
    const none = filterRows(rows, open);
    assert.equal(none.shown.length, 0);
    assert.match(none.hidden, /^Nothing matches\. 2 pipelines are hidden by license\. Their training data counts too\./);
    assert.equal(filterRows(rows, {...open, countTraining: false}).shown.length, 2);
    assert.equal(filterRows(rows, withLicenseMode(rows, NO_FILTERS, 'non-commercial')).shown.length, 2);
    assert.equal(licenseMode(rows, {...NO_FILTERS, licenses: ['Apache-2.0']}), 'own');
    assert.deepEqual(filterRows(rowsOf(having(BOX), 'model'), {...NO_FILTERS, show: 'absent'}).shown.map(row => row.key), ['body']);
    const markup = renderToStaticMarkup(<DownloadsFilters rows={rows} filters={NO_FILTERS} onChange={() => {}}/>);
    for (const text of ['Built in (2)', 'Only open licenses', 'Advanced', 'Apache-2.0 (2)', 'CC-BY-NC-4.0 (2)', 'Count its licenses']) assert.ok(markup.includes(text), text);
});

test('the license note tells what is not settled, and never calls an unknown license allowed', () => {
    assert.match(licenseNote(rowsOf(LIBRARY, 'model')[0], true), /allow commercial use of your results\. Some of the training data .* not settled in law\.$/);
    const unknown = {...LIBRARY, models: [model('box', ['m'], {license: null, commercial_use: 'unknown', training: 'unknown'})]};
    const [row] = rowsOf(unknown, 'model');
    assert.deepEqual([row.license, row.use, row.useIsOpen], ['Not recorded', 'Commercial use not known', false]);
    assert.match(licenseNote(row, true), /ask its author/);
    assert.equal(licenseNote({...row, madeByUser: true}, true), 'License: unknown. You imported this model yourself. Check its license before you share it.');
});

test('the removal of a pipeline names the models that go and those that stay', () => {
    const library = having({...BOX, ...BODY}, {Standard: {ready: true, removes: ['body:l-fp16', 'body:l-fp32'], shares: [['box:m-fp16', ['High-res']], ['box:m-fp32', ['High-res']]]}});
    const plan = removalPlan(library, 'pipeline', 'Standard', true)!;
    assert.deepEqual(plan.files, [{name: 'BODY, l', size: '150 MB'}]);
    assert.deepEqual([plan.intro, plan.notes.map(note => note.text), plan.removal, plan.trash],
        ['This model goes with it:', ['BOX stays, because High-res uses it too.'], {pipeline: 'Standard'}, []]);
});

test('the removal of one file tells which pipelines stop, or keep only one precision', () => {
    const library = having({...BOX, ...BODY}, {Standard: {ready: true}});
    const one = removalPlan(library, 'model', 'body', true, 'body:l-fp32')!;
    assert.deepEqual([one.files, one.notes.map(note => note.text), one.removal], [[{name: 'BODY, l, FP32', size: '100 MB'}], ['Standard then runs with FP16 only.'], {files: ['body:l-fp32']}]);
    const all = removalPlan(library, 'model', 'body', true)!;
    assert.deepEqual(all.notes, [{text: 'Standard stops working without these files.', caution: true}]);
});

test('a file of the user goes to the recycle bin, and stays where there is none', () => {
    const own = having({...BOX, 'box:m-fp32': 'own'});
    const mine = {...own, models: own.models.map(item => item.id === 'box' ? {...item, own_file: '/data/downloads/models/box/box.yaml'} : item)};
    const plan = removalPlan(mine, 'model', 'box', true)!;
    assert.deepEqual([plan.removal, plan.trash], [{files: ['box:m-fp16']}, ['/data/downloads/models/box/m-fp32.onnx', '/data/downloads/models/box/box.yaml']]);
    const browser = removalPlan(mine, 'model', 'box', false)!;
    assert.deepEqual([browser.removal, browser.trash], [{files: ['box:m-fp16']}, []]);
    const saved = {...LIBRARY, pipelines: [pipeline('Mine', [], {made_by_user: true, own_file: '/data/downloads/pipelines/mine.yaml'})]};
    assert.deepEqual(removalPlan(saved, 'pipeline', 'Mine', true)!.trash, ['/data/downloads/pipelines/mine.yaml']);
    assert.match(removalPlan(saved, 'pipeline', 'Mine', false)!.notes[0].text, /stays/);
});

test('the storage counts what a removal of all downloads frees, and what stays', () => {
    const library = having({'box:m-fp16': 'downloaded', 'box:m-fp32': 'own', 'body:l-fp16': 'bundled'});
    const {downloads, ...sums} = storageOf(library);
    assert.deepEqual([downloads, sums], [[{name: 'Downloaded models', bytes: 50e6}], {downloaded: 50e6, bundled: 50e6, own: 100e6, total: 200e6}]);
    const converter = {...library, deeplabcut_converter: {...library.deeplabcut_converter, installed: true}};
    assert.deepEqual(storageOf(converter).downloads.at(-1), {name: 'DeepLabCut converter', bytes: 1.4e9});
    assert.deepEqual(converterRemoval(converter).removal, {deeplabcut_converter: true});
});

test('the button shows the download that has its files, and waits for another one', () => {
    const waiting = {key: 'model:body', wants: ['body:l-fp16'], command: async () => job({})};
    assert.deepEqual(progressOf('pipeline:Standard', ['box:m-fp16'], job({}), []), {text: 'Downloading 30%', percent: 30, canCancel: true});
    assert.deepEqual(progressOf('model:body', ['body:l-fp16'], job({}), [waiting]), {text: 'Waiting', percent: 0, canCancel: true});
    assert.equal(progressOf('model:body', ['body:l-fp16'], job({}), []), null);
    assert.equal(progressOf('provider:cuda', ['cuda'], job({kind: 'execution_provider', name: 'cuda', phase: 'verify', files: []}), [])?.text, 'Installing…');
    assert.equal(progressOf('pipeline:Standard', ['box:m-fp16'], job({state: 'done'}), []), null);
    assert.match(notRemoved({removed: [], freed_bytes: 0, failed: [['CUDA', 'in-use']]})!, /Restart FreeMoCap/);
});

test('the window opens on the pipelines, and the pop-out does not repeat the button of the row', () => {
    const markup = page(LIBRARY);
    for (const text of ['Pipelines 2', 'Models 2', 'Execution providers 2', 'Standard', 'High-res']) assert.ok(markup.includes(text), text);
    assert.equal(markup.match(/>Download</g)?.length, 2);
    const detail = page(LIBRARY, {}, {kind: 'pipeline', key: null});
    assert.ok(detail.includes('Models it runs') && detail.includes('has-detail'));
    assert.equal(detail.match(/>Download</g)?.length, 2);
    const models = page(LIBRARY, {}, {kind: 'model', key: 'body'});
    assert.ok(models.includes('Choose sizes') && models.includes('Precision') && models.includes('Pipelines that use it') === false);
    assert.equal(models.match(/>Download</g)?.length, 1 + 4); // the row of BOX, and each file of BODY
});

test('a running download shows on its row, and a failed one leaves its reason there', () => {
    const files = LIBRARY.pipelines[0].files;
    const markup = page(LIBRARY, {download: job({files})});
    assert.ok(markup.includes('Downloading 30%') && markup.includes('Cancel the download of Standard'));
    assert.equal(markup.match(/>Download</g)?.length, 1); // High-res still needs its own model
    assert.ok(page(LIBRARY, {failures: {'pipeline:Standard': 'huggingface.co did not answer.'}}).includes('The download failed: huggingface.co did not answer.'));
});

test('an import asks only for what the project does not say, and waits for each answer', () => {
    const project = {task: 'openfield', runs: ['a', 'b'], run: 'a', video_sizes: [[640, 480]] as [number, number][]};
    assert.deepEqual(importRequest('C:/lab', choicesFor(project)), {folder: 'C:/lab', name: 'openfield', run: 'a', size: [640, 480]});
    assert.equal(importRequest('C:/lab', choicesFor({...project, run: null})), null);
    for (const video_sizes of [[], [[640, 480], [320, 240]] as [number, number][]]) {
        const choices = choicesFor({...project, video_sizes});
        assert.equal(importRequest('C:/lab', choices), null);
        assert.deepEqual(importRequest('C:/lab', {...choices, name: ' Mouse ', width: '320', height: '240'})?.size, [320, 240]);
    }
    assert.equal(importRequest('C:/lab', {...choicesFor(project), name: ' '}), null);
});

test('the window knows a name that an import uses already, also when only the model is left', () => {
    const library = {...LIBRARY, models: [...LIBRARY.models, model('mouse', [], {name: 'My Mouse', source: 'deeplabcut'})]};
    assert.ok(isImported(library, 'my-mouse') && !isImported(library, 'My mouse 2') && !isImported(library, 'Standard'));
});

test('the converter and the import show their progress', () => {
    const converter = job({kind: 'deeplabcut_converter', name: null, phase: 'install', files: []});
    assert.equal(progressOf('x', ['deeplabcut_converter'], converter, [])?.text, 'Installing…');
    assert.equal(progressOf('x', ['deeplabcut_import'], converter, []), null);
    assert.equal(progressOf('x', ['deeplabcut_import'], job({kind: 'deeplabcut_import', name: 'Mouse', phase: 'convert', files: []}), [])?.text, 'Converting…');
});
