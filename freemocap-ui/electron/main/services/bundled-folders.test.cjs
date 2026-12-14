// Run from freemocap-ui: node --test electron/main/services/bundled-folders.test.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const {transformSync} = require('esbuild');
const {readFileSync} = require('node:fs');

const code = transformSync(readFileSync(path.join(__dirname, 'bundled-folders.ts'), 'utf8'),
    {loader: 'ts', platform: 'node', format: 'cjs'}).code;
const module_ = {exports: {}};
vm.runInNewContext(code, {module: module_, exports: module_.exports, require});
// The vm context has its own Object, so each result is copied into this one.
const bundledFolderEnv = (...args) => ({...module_.exports.bundledFolderEnv(...args)});
const resources = path.join('/opt', 'FreeMoCap', 'resources');

test('an offline install gives both bundled folders to the server', () => {
    assert.deepEqual(bundledFolderEnv(resources, {}, () => true), {
        SKELLYTRACKER_EP_BUNDLE_DIR: path.join(resources, 'eps'),
        SKELLYTRACKER_MODELS_DIR: path.join(resources, 'models'),
    });
});

test('an online install, a source run and a variable set already give nothing', () => {
    assert.deepEqual(bundledFolderEnv(resources, {}, () => false), {});
    assert.deepEqual(bundledFolderEnv(undefined, {}, () => true), {});
    assert.deepEqual(bundledFolderEnv(resources, {SKELLYTRACKER_EP_BUNDLE_DIR: '/dev/eps'},
        folder => folder.endsWith('eps')), {});
});
