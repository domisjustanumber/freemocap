import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {progressOf} from '@/hooks/useTrackingLibrary';
import type {Plugin, PluginLaunch, PluginScreen} from '@/services/server/plugins';
import PluginForm from './PluginForm';
import PluginsTab, {installKey, statusOf} from './PluginsTab';
import {answersOf, draftOf, kindOf} from './plugin-form';

const SCREEN: PluginScreen = {number: 3, errors: {name: 'Give another name.'}, values: {name: 'Mouse', size: 512, use: 2}, form: {
    type: 'object', title: 'Choose', description: 'Tell how it must run.', required: ['name', 'key', 'points'], properties: {
        folder: {type: 'string', format: 'directory-path'}, name: {type: 'string', title: 'Name'}, key: {type: 'string', format: 'password'},
        use: {oneOf: [{const: 1, title: 'One'}, {const: 2, title: 'Two'}]}, license: {enum: ['MIT', 'Apache-2.0']}, fast: {type: 'boolean', default: true},
        size: {type: 'integer', default: 256}, scale: {type: 'number'}, points: {type: 'array', items: {type: 'string'}},
    }}};
const plugin = (more: Partial<Plugin> = {}): Plugin => ({
    name: 'example', title: 'Example', summary: 'A test.', type: 'converter', version: '0.1.0', author: null, origin: 'by_hand', source: null, experimental: false, ready: true, update: null, problem: null,
    ask_first: true, download_bytes: null, installed_bytes: null, has_data: false, folder: 'C:/data/plugins/example', ...more,
});
const launch = (more: Partial<PluginLaunch> = {}): PluginLaunch => ({
    name: 'example', title: 'Example', state: 'running', fraction: null, text: '', notices: [], pictures: [], address: null, screen: null, keys: [], message: '', log: '', ...more,
});
const tab = (plugins: Plugin[], running: PluginLaunch | null = null) => renderToStaticMarkup(<PluginsTab list={{plugins, folder: '', sources: [], skipped_sources: [], launch: running, download: null}}
    controls={{download: null, queue: [], failures: {}, start: () => {}, cancel: () => {}}} onLaunch={() => {}} onRemove={() => {}}/>);

test('a screen starts with its values and defaults, and gives answers of the right type', () => {
    assert.deepEqual(Object.values(SCREEN.form.properties as object).map(kindOf), ['folder', 'text', 'hidden', 'pick', 'pick', 'tick', 'number', 'number', 'names']);
    const draft = draftOf(SCREEN);
    assert.deepEqual(draft, {folder: '', name: 'Mouse', key: '', use: '1', license: '', fast: true, size: '512', scale: '', points: ''});
    assert.deepEqual(answersOf(SCREEN, draft), {name: 'Mouse', use: 2, fast: true, size: 512, points: []}); // an empty control gives no answer
    assert.deepEqual(answersOf(SCREEN, {...draft, points: ' nose \n\ntail\n', license: '0', scale: '0.5', fast: false}),
        {name: 'Mouse', use: 2, license: 'MIT', fast: false, size: 512, scale: 0.5, points: ['nose', '', 'tail']});
});

test('each kind of field has a control with its name, a hidden one hides its text, and an error is at its field', () => {
    const html = renderToStaticMarkup(<PluginForm screen={SCREEN} draft={{...draftOf(SCREEN), key: 'secret'}} onChange={() => {}}/>);
    assert.match(html, /type="password"[^>]*aria-label="key"/);
    assert.match(html, /<textarea[^>]*aria-label="points"/);
    assert.match(html, /role="switch" aria-checked="true" aria-label="fast"/);
    assert.match(html, /Tell how it must run\./);
    assert.match(html, /role="alert">Give another name\./);
});

test('a row offers one step, and the label of Launch stays while the plugin runs', () => {
    assert.match(tab([plugin({ready: false})]), /Install/);
    assert.match(tab([plugin()]), /Launch/);
    const waits = tab([plugin()], launch({screen: SCREEN}));
    assert.match(waits, /Needs your answer/);
    assert.match(waits, /Launch/);
    const old = tab([plugin({ready: false, problem: 'Example needs a newer FreeMoCap.'})]);
    assert.match(old, /needs a newer FreeMoCap/);
    assert.doesNotMatch(old, /Install|Launch/);
    assert.match(tab([]), /copy its folder into the plugins folder/);
});

test('a row shows the experimental label and the source of the user, also before the install', () => {
    const official = tab([plugin({origin: 'official'})]);
    assert.match(official, />Official</);
    assert.doesNotMatch(official, /Experimental|From your source/);
    assert.match(tab([plugin({origin: 'official', experimental: true})]), />Experimental</);
    const offer = tab([plugin({origin: null, ready: false, source: 'https://lab.example/plugins.json', experimental: true})]);
    assert.match(offer, />From your source</);
    assert.match(offer, />Experimental</);
});

test('a row tells what the plugin does now, and only its own install shows there', () => {
    assert.equal(statusOf(plugin(), launch({text: 'Converting'})).text, 'Converting');
    assert.equal(statusOf(plugin(), launch({name: 'other'})).text, 'A test.');
    assert.equal(statusOf(plugin(), launch({state: 'failed'})).text, 'A test.');
    assert.equal(statusOf(plugin(), null, 'no network').text, 'The install failed: no network');
    const job = {kind: 'plugin', name: 'example', state: 'running', phase: 'install', bytes_done: 0, bytes_total: null, error: null, files: []} as const;
    const progress = (one: Plugin) => progressOf(installKey(one), [installKey(one)], {...job, files: []}, [])?.text;
    assert.deepEqual([progress(plugin()), progress(plugin({name: 'other'}))], ['Installing…', undefined]);
});
