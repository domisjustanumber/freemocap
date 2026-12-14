// Run from freemocap-ui: node --test electron/main/services/install-kind.test.cjs
// Bundles in memory; reads no real system file.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const {transformSync} = require('esbuild');
const {readFileSync} = require('node:fs');

const code = transformSync(readFileSync(path.join(__dirname, 'install-kind.ts'), 'utf8'),
    {loader: 'ts', platform: 'node', format: 'cjs'}).code;

function load(execResult) {
    const module = {exports: {}};
    const child = {execFile: (_cmd, _args, _opts, callback) => callback(execResult)};
    vm.runInNewContext(code, {module, exports: module.exports, process,
        require: name => name === 'node:child_process' ? child : require(name)});
    return module.exports;
}

function detect({env = {}, files = {}} = {}) {
    return load(null).detectInstallKind({
        env, resourcesPath: '/opt/FreeMoCap/resources',
        exists: file => file in files,
        read: file => files[file],
    });
}

test('each install kind comes from its own sign', () => {
    assert.equal(detect({env: {SNAP: '/snap/freemocap/1', SNAP_NAME: 'freemocap'}}), 'snap');
    assert.equal(detect({env: {FLATPAK_ID: 'org.freemocap.FreeMoCap'}}), 'flatpak');
    assert.equal(detect({files: {'/.flatpak-info': ''}}), 'flatpak');
    assert.equal(detect({env: {APPIMAGE: '/opt/apps/FreeMoCap.AppImage'}}), 'appimage');
    assert.equal(detect({files: {'/opt/FreeMoCap/resources/package-type': 'deb\n'}}), 'deb');
    assert.equal(detect(), 'other');
});

test('a snap wins over the AppImage variable, and only snap and Flatpak are sandboxes', () => {
    assert.equal(detect({env: {SNAP: '/snap/x/1', SNAP_NAME: 'x', APPIMAGE: '/a'}}), 'snap');
    const service = load(null);
    assert.deepEqual(['snap', 'flatpak', 'appimage', 'deb', 'other'].map(k => service.isSandboxed(k)),
        [true, true, false, false, false]);
});

test('the camera plug answer is true, false or null', async () => {
    assert.equal(await load(null).snapCameraConnected('snap'), true);
    assert.equal(await load(Object.assign(new Error('not connected'), {code: 1})).snapCameraConnected('snap'), false);
    assert.equal(await load(Object.assign(new Error('no snapctl'), {code: 'ENOENT'})).snapCameraConnected('snap'), null);
    assert.equal(await load(null).snapCameraConnected('deb'), null);
});
