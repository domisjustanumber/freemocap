// Run from freemocap-ui: node --test electron/main/base-folder.test.cjs
// The environment variable FREEMOCAP_BASE_FOLDER wins over the saved data folder and is never saved. The server start,
// the take bridge and the renderer all read getBaseDataFolder.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {transformSync} = require('esbuild');

const code = transformSync(readFileSync(path.join(__dirname, 'base-folder.ts'), 'utf8'),
    {loader: 'ts', platform: 'node', format: 'cjs'}).code;

test('the environment variable wins over the saved folder, and a change of the saved folder does not write it', t => {
    const userData = mkdtempSync(path.join(os.tmpdir(), 'base-folder-'));
    t.after(() => rmSync(userData, {recursive: true}));
    const config = path.join(userData, 'freemocap-config.json');
    const [saved, picked, fromEnvironment] = ['saved', 'picked', 'environment'].map(name => path.join(userData, name));
    writeFileSync(config, JSON.stringify({baseDataFolder: saved, other: 1}));
    const env = {};
    const module = {exports: {}};
    vm.runInNewContext(code, {module, exports: module.exports, console, process: {env},
        require: name => name === 'electron' ? {app: {getPath: () => userData}} : require(name)});
    const folder = module.exports;

    assert.equal(folder.getBaseDataFolder(), saved);
    env.FREEMOCAP_BASE_FOLDER = ' ';
    assert.equal(folder.getBaseDataFolder(), saved);
    env.FREEMOCAP_BASE_FOLDER = fromEnvironment;
    assert.equal(folder.getBaseDataFolder(), fromEnvironment);
    folder.setBaseDataFolder(picked);
    assert.equal(folder.getBaseDataFolder(), fromEnvironment);
    assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), {baseDataFolder: picked, other: 1});
    folder.resetBaseDataFolder();
    assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), {other: 1});
    delete env.FREEMOCAP_BASE_FOLDER;
    assert.equal(folder.getBaseDataFolder(), path.join(os.homedir(), 'freemocap_data'));
});
