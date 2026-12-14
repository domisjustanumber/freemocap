// Run from freemocap-ui: node --test electron/main/services/python-server.test.cjs
// Runs the real lifecycle service with a fake child process; no applications launch.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {transformSync} = require('esbuild');

const code = transformSync(readFileSync(path.join(__dirname, 'python-server.ts'), 'utf8'),
    {loader: 'ts', platform: 'node', format: 'cjs'}).code;

test('graceful child exit clears ownership and cannot kill a stale PID later', async () => {
    const children = [];
    const killed = [];
    const module = {exports: {}};
    const stubs = {
        child_process: {exec() {
            const child = Object.assign(new EventEmitter(), {
                pid: 1000 + children.length, killed: false, stdout: new EventEmitter(),
            });
            children.push(child);
            setImmediate(() => child.stdout.emit('data', 'FREEMOCAP_PORT=54329\n'));
            return child;
        }},
        'node:fs': {existsSync: () => true, statSync: () => ({isFile: () => true}),
            accessSync() {}, constants: {F_OK: 0, R_OK: 4, X_OK: 1}},
        './logger': {LifecycleLogger: {logPythonProcess() {}}},
        '../app-paths': {PYTHON_EXECUTABLE_CANDIDATES: []},
        '../base-folder': {getBaseDataFolder: () => 'test-data', FREEMOCAP_BASE_FOLDER_ENV_VAR: 'FREEMOCAP_BASE_FOLDER'},
        './install-kind': {getInstallKind: () => 'source', FREEMOCAP_INSTALL_KIND_ENV_VAR: 'FREEMOCAP_INSTALL_KIND'},
        'tree-kill': (pid, callback) => {killed.push(pid); callback();},
    };
    vm.runInNewContext(code, {module, exports: module.exports, process, console,
        setTimeout, clearTimeout, require: name => stubs[name] ?? require(name)});
    const {PythonServer} = module.exports;
    assert.equal(await PythonServer.start('test-server.exe'), 54329);
    assert.equal(PythonServer.isRunning(), true);
    children[0].emit('exit', 0);
    assert.equal(PythonServer.isRunning(), false);
    assert.equal(PythonServer.getProcessInfo(), null);
    assert.equal(PythonServer.getCurrentExecutablePath(), null);
    await PythonServer.shutdown();
    assert.deepEqual(killed, []);
    await PythonServer.start('test-server.exe');
    // A delayed event from an earlier process must not clear its replacement.
    children[0].emit('error', new Error('late old-process event'));
    assert.equal(PythonServer.getProcessInfo().pid, children[1].pid);
    assert.equal(PythonServer.getCurrentExecutablePath(), 'test-server.exe');
    children[1].emit('exit', 0);
});

function loadServer({fetchImpl, exitOnShutdown}) {
    const children = [];
    const killed = [];
    const requests = [];
    const dialogs = [];
    const timeouts = [];
    const module = {exports: {}};
    const stubs = {
        child_process: {exec() {
            const child = Object.assign(new EventEmitter(), {
                pid: 2000 + children.length, killed: false, exitCode: null, stdout: new EventEmitter(),
            });
            child.kill = () => { child.killed = true; };
            children.push(child);
            setImmediate(() => child.stdout.emit('data', 'FREEMOCAP_PORT=54330\n'));
            return child;
        }},
        'node:fs': {existsSync: () => true, statSync: () => ({isFile: () => true}),
            accessSync() {}, constants: {F_OK: 0, R_OK: 4, X_OK: 1}},
        './logger': {LifecycleLogger: {logPythonProcess() {}}},
        '../app-paths': {PYTHON_EXECUTABLE_CANDIDATES: []},
        '../base-folder': {getBaseDataFolder: () => 'test-data', FREEMOCAP_BASE_FOLDER_ENV_VAR: 'FREEMOCAP_BASE_FOLDER'},
        './install-kind': {getInstallKind: () => 'source', FREEMOCAP_INSTALL_KIND_ENV_VAR: 'FREEMOCAP_INSTALL_KIND'},
        'tree-kill': (pid, callback) => {killed.push(pid); callback();},
        electron: {dialog: {showMessageBox: async options => { dialogs.push(options); return {response: 0}; }}},
    };
    const fetch = async (url, options) => {
        requests.push({url, method: options.method});
        if (exitOnShutdown) setImmediate(() => { children.at(-1).exitCode = 0; children.at(-1).emit('exit', 0); });
        return fetchImpl();
    };
    // The shutdown grace and settle delays run instantly and are recorded; port discovery keeps its real timeout.
    const fastTimeout = (callback, ms) => { timeouts.push(ms); return setTimeout(callback, ms === 30_000 ? ms : 0); };
    vm.runInNewContext(code, {module, exports: module.exports, process, console, fetch, AbortSignal,
        setTimeout: fastTimeout, clearTimeout, require: name => stubs[name] ?? require(name)});
    return {PythonServer: module.exports.PythonServer, children, killed, requests, dialogs, timeouts};
}

const answer = body => async () => ({ok: true, json: async () => body});

test('shutdown asks the backend to exit and kills nothing when it does', async () => {
    const {PythonServer, killed, requests, dialogs} = loadServer({
        fetchImpl: answer({status: 'shutdown_initiated'}), exitOnShutdown: true});
    await PythonServer.start('test-server.exe');
    // Window close and quit both ask; one request, one shutdown.
    await Promise.all([PythonServer.shutdown(), PythonServer.shutdown()]);
    assert.deepEqual(requests, [{url: 'http://127.0.0.1:54330/shutdown', method: 'POST'}]);
    assert.deepEqual(killed, []);
    assert.deepEqual(dialogs, []);
    assert.equal(PythonServer.isRunning(), false);
});

test('shutdown waits for the camera close of a running camera check before the last-resort kill', async () => {
    const {PythonServer, children, killed, dialogs, timeouts} = loadServer({
        fetchImpl: answer({status: 'shutdown_initiated', camera_close_seconds: 154}), exitOnShutdown: false});
    await PythonServer.start('test-server.exe');
    await PythonServer.shutdown();
    assert.ok(timeouts.includes(10_000 + 154_000), timeouts);
    assert.equal(dialogs.length, 1);
    assert.match(dialogs[0].message, /closing the cameras/);
    assert.deepEqual(killed, [children[0].pid]);
});

test('shutdown kills the process tree only when the backend does not exit', async () => {
    const {PythonServer, children, killed, requests} = loadServer({
        fetchImpl: async () => { throw new Error('connection refused'); }, exitOnShutdown: false});
    await PythonServer.start('test-server.exe');
    await PythonServer.shutdown();
    assert.equal(requests.length, 1);
    assert.deepEqual(killed, [children[0].pid]);
    assert.equal(PythonServer.isRunning(), false);
});

test('Python stderr survives shutdown and an old child cannot overwrite the next session', async t => {
    const fs = require('node:fs/promises');
    const os = require('node:os');
    const {PassThrough} = require('node:stream');
    const {finished} = require('node:stream/promises');
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'freemocap-server-log-'));
    t.after(() => fs.rm(directory, {recursive: true, force: true}));
    const module = {exports: {}};
    const writes = [];
    const source = transformSync(readFileSync(path.join(__dirname, 'logger.ts'), 'utf8'),
        {loader: 'ts', platform: 'node', format: 'cjs'}).code;
    vm.runInNewContext(source, {module, exports: module.exports, console, require(name) {
        if (name === 'electron') return {app: {getPath: () => directory}};
        if (name === 'node:fs') return {...require(name), createWriteStream(...args) {
            const writer = require(name).createWriteStream(...args);
            writes.push(finished(writer));
            return writer;
        }};
        return require(name);
    }});
    const logger = module.exports.LifecycleLogger;
    const child = pid => Object.assign(new EventEmitter(), {pid, stdout: new PassThrough(), stderr: new PassThrough()});
    const first = child(111), second = child(222);
    logger.logPythonProcess(first);
    first.stderr.write('first failure');
    first.emit('close', 1, null);
    await writes[0];
    const file = logger.getPythonServerLogPath();
    assert.match(await fs.readFile(file, 'utf8'), /first failure/);
    logger.logPythonProcess(second);
    first.stderr.write('stale diagnostic');
    second.stdout.write('second ready');
    second.stderr.write('second failure');
    second.emit('close', 1, null);
    await writes[1];
    const contents = await fs.readFile(file, 'utf8');
    assert.match(contents, /second ready/);
    assert.match(contents, /second failure/);
    assert.match(contents, /Process closed: code=1/);
    assert.doesNotMatch(contents, /stale diagnostic|first failure/);
});
