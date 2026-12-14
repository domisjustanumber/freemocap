// Run from freemocap-ui: node --test electron/main/services/install-kind.test.cjs
// Tests the install kind rules with made-up facts; nothing is read from this system.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {transformSync} = require('esbuild');

const code = transformSync(readFileSync(path.join(__dirname, 'install-kind.ts'), 'utf8'),
    {loader: 'ts', platform: 'node', format: 'cjs'}).code;

function load() {
    const module = {exports: {}};
    const stubs = {electron: {app: {isPackaged: true}}};
    vm.runInNewContext(code, {module, exports: module.exports, process,
        require: name => stubs[name] ?? require(name)});
    return module.exports;
}

const {resolveInstallKind} = load();

function facts(overrides) {
    return {platform: 'linux', env: {}, execPath: '/usr/lib/freemocap/freemocap', isPackaged: true,
        listDir: () => [], ...overrides};
}

test('an app that is not packaged is source', () => {
    assert.equal(resolveInstallKind(facts({isPackaged: false, env: {APPIMAGE: '/x.AppImage'}})), 'source');
});

test('the Linux kinds come from their environment variables, then the /opt folder of the deb', () => {
    assert.equal(resolveInstallKind(facts({env: {APPIMAGE: '/x.AppImage'}})), 'linux-appimage');
    assert.equal(resolveInstallKind(facts({env: {SNAP: '/snap/freemocap/1'}})), 'linux-snap');
    assert.equal(resolveInstallKind(facts({env: {FLATPAK_ID: 'org.freemocap.FreeMoCap'}})), 'linux-flatpak');
    assert.equal(resolveInstallKind(facts({execPath: '/opt/FreeMoCap/freemocap'})), 'linux-deb');
    assert.equal(resolveInstallKind(facts({})), 'unknown');
});

test('Windows is the exe when the NSIS uninstaller is next to the app, else the zip', () => {
    const win = {platform: 'win32', execPath: 'C:\\Apps\\FreeMoCap\\FreeMoCap.exe'};
    assert.equal(resolveInstallKind(facts({...win, listDir: () => ['FreeMoCap.exe', 'Uninstall FreeMoCap.exe']})),
        'windows-exe');
    assert.equal(resolveInstallKind(facts({...win, listDir: () => ['FreeMoCap.exe']})), 'windows-zip');
    assert.equal(resolveInstallKind(facts({...win, listDir: () => {throw new Error('no access');}})), 'windows-zip');
});

test('macOS is one kind', () => {
    assert.equal(resolveInstallKind(facts({platform: 'darwin', execPath: '/Applications/FreeMoCap.app/x'})), 'macos');
});
