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


/** The real logger on a temporary folder. Each `session()` is one start of the app. */
async function loggerSessions(t) {
    const fs = require('node:fs/promises');
    const os = require('node:os');
    const {PassThrough} = require('node:stream');
    const {finished} = require('node:stream/promises');
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'freemocap-server-log-'));
    t.after(() => fs.rm(directory, {recursive: true, force: true}));
    const source = transformSync(readFileSync(path.join(__dirname, 'logger.ts'), 'utf8'),
        {loader: 'ts', platform: 'node', format: 'cjs'}).code;
    const read = name => fs.readFile(path.join(directory, 'logs', name), 'utf8');
    const session = (fsStubs = {}) => {
        const module = {exports: {}};
        const writes = [];
        vm.runInNewContext(source, {module, exports: module.exports, console: {...console, error() {}}, require(name) {
            if (name === 'electron') return {app: {getPath: () => directory}};
            if (name === 'node:fs') return {...require(name), createWriteStream(...args) {
                const writer = require(name).createWriteStream(...args);
                writes.push(finished(writer));
                return writer;
            }, ...fsStubs};
            return require(name);
        }});
        const logger = module.exports.LifecycleLogger;
        const start = () => {
            const child = Object.assign(new EventEmitter(), {pid: 111, stdout: new PassThrough(), stderr: new PassThrough()});
            logger.logPythonProcess(child);
            const written = writes.at(-1);
            return {child, async close() {child.emit('close', 1, null); await written;}};
        };
        return {start, async run(text) {const server = start(); server.child.stderr.write(text); await server.close();}};
    };
    return {session, current: () => read('python-server.log'), previous: () => read('python-server.previous.log')};
}

test('a server restart keeps the log of the crash, also its output after the restart', async t => {
    const {session, current, previous} = await loggerSessions(t);
    const app = session();
    const first = app.start();
    first.child.stderr.write('first failure');
    const second = app.start();
    first.child.stderr.write('late diagnostic');
    await first.close();
    second.child.stdout.write('second ready');
    second.child.stderr.write('second failure');
    await second.close();
    const contents = await current();
    for (const text of ['first failure', 'late diagnostic', 'second ready', 'second failure']) assert.ok(contents.includes(text), text);
    assert.equal(contents.match(/Process closed: code=1/g).length, 2);
    await assert.rejects(previous, {code: 'ENOENT'});
});

test('the next start of the app keeps the log of one previous session', async t => {
    const {session, current, previous} = await loggerSessions(t);
    await session().run('session one');
    await session().run('session two');
    assert.match(await previous(), /session one/);
    await session().run('session three');
    assert.match(await previous(), /session two/);
    assert.doesNotMatch(await previous(), /session one/);
    assert.match(await current(), /session three/);
    assert.doesNotMatch(await current(), /session two/);
});

test('a log that cannot be renamed loses nothing and does not stop the start', async t => {
    const {session, current} = await loggerSessions(t);
    await session().run('session one');
    await session({renameSync() {throw Object.assign(new Error('busy'), {code: 'EBUSY'});}}).run('session two');
    assert.match(await current(), /session one[^]*session two/);
});

test('early signal termination reports signal name and log path instead of code null', async () => {
    const module = {exports: {}};
    const stubs = {
        child_process: {exec() {
            const child = Object.assign(new EventEmitter(), {
                pid: 4242, killed: false, stdout: new EventEmitter(),
            });
            setImmediate(() => child.emit('exit', null, 'SIGILL'));
            return child;
        }},
        'node:fs': {existsSync: () => true, statSync: () => ({isFile: () => true}),
            accessSync() {}, constants: {F_OK: 0, R_OK: 4, X_OK: 1}},
        './logger': {LifecycleLogger: {
            logPythonProcess() {},
            getPythonServerLogPath: () => '/tmp/freemocap/python-server.log',
        }},
        '../app-paths': {PYTHON_EXECUTABLE_CANDIDATES: []},
        '../base-folder': {getBaseDataFolder: () => 'test-data', FREEMOCAP_BASE_FOLDER_ENV_VAR: 'FREEMOCAP_BASE_FOLDER'},
        'tree-kill': (_pid, callback) => callback(),
    };
    vm.runInNewContext(code, {module, exports: module.exports, process, console,
        setTimeout, clearTimeout, require: name => stubs[name] ?? require(name)});
    const {PythonServer} = module.exports;
    await assert.rejects(
        () => PythonServer.start('test-server.exe'),
        /exited with signal SIGILL before reporting a port\. See \/tmp\/freemocap\/python-server\.log/,
    );
    assert.equal(PythonServer.isRunning(), false);
    assert.equal(PythonServer.getCurrentExecutablePath(), null);
});
