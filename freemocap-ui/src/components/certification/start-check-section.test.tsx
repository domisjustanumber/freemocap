// Bundled by tools/test-sdk-integration.mjs, then node --test.
// The start button reads "Run quick checks". While the server reports a quick-level run it reads "Running..." and is
// disabled; with no run it comes back, enabled (ADR-2CC2).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {Provider} from 'react-redux';
import {configureStore} from '@reduxjs/toolkit';
import '@/store';  // the store's modules load before the section's imports of them
import {StartCheckSection} from './StartCheckSection';

const render = (run?: object) => {
    const certification = {host: {name: 'h', os: 'o'}, items: [], gpu_held_by: [], pending_reports: [], start_results: [], run};
    const store = configureStore({reducer: () => ({connection: {isConnected: false, serverPid: null, certification}, blender: {}})});
    return renderToStaticMarkup(<Provider store={store}><StartCheckSection/></Provider>);
};
const startButton = (html: string) => html.match(/<button[^>]*primary accent[^>]*>.*?<\/button>/s)?.[0] ?? '';

test('the start button reads Running... and is disabled only while the server reports a quick-level run', () => {
    const idle = startButton(render());
    assert.match(idle, />Run quick checks<\/p>/);
    assert.ok(!/disabled/.test(idle), idle);
    const running = startButton(render({level: 'quick', items: [], state: 'running', done: 1, total: 5, package: 'freemocap', rows: []}));
    assert.match(running, />Running\.\.\.<\/p>/);
    assert.match(running, /disabled=""/);
    const full = startButton(render({level: 'full', items: [], state: 'running', done: 1, package: 'skellytracker', rows: []}));
    assert.match(full, />Run quick checks<\/p>/, 'a full benchmark has its own section; the server refuses a quick start then');
});
