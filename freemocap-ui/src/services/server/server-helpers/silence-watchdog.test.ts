// The live tiles and the connection status follow the connection state at once (ADR-TPG7): an open socket that gets
// no message for SILENCE_LIMIT_MS (15 s) counts as a lost server. The provider (`ServerContextProvider.tsx`) then drops the
// socket, which clears the tiles and the status, and connects again. A page that was frozen or throttled does not
// count its own freeze as silence. `e2e/connection-loss.spec.ts` tests the provider.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CHECK_INTERVAL_MS, SILENCE_LIMIT_MS, createSilenceWatchdog} from './silence-watchdog';

function setup() {
    let time = 0, silent = 0;
    const watchdog = createSilenceWatchdog(() => { silent++; }, () => time);
    /** Moves the clock in ticks of CHECK_INTERVAL_MS, with a message at each tick when `messages` is true. */
    const run = (ms: number, messages = false): void => {
        for (let elapsed = 0; elapsed < ms; elapsed += CHECK_INTERVAL_MS) {
            time += CHECK_INTERVAL_MS;
            if (messages) watchdog.message();
            watchdog.tick();
        }
    };
    return {watchdog, run, silent: () => silent, jump: (ms: number) => { time += ms; }};
}

test('an open connection with no message for the limit is silent once', () => {
    const {watchdog, run, silent} = setup();
    watchdog.connected();
    run(SILENCE_LIMIT_MS);
    assert.equal(silent(), 0, 'the limit itself is not yet silence');
    run(CHECK_INTERVAL_MS);
    assert.equal(silent(), 1);
    run(10 * SILENCE_LIMIT_MS);
    assert.equal(silent(), 1, 'one report until the next connection');
});

test('a server that says nothing for 9.5 s while it loads its models keeps its connection, and 15 s is the limit', () => {
    const {watchdog, run, silent} = setup();
    watchdog.connected();
    run(9500);
    assert.equal(silent(), 0);
    assert.equal(SILENCE_LIMIT_MS, 15000);
});

test('regular messages keep the connection, and a new connection arms the watchdog again', () => {
    const {watchdog, run, silent} = setup();
    watchdog.connected();
    run(10 * SILENCE_LIMIT_MS, true);
    assert.equal(silent(), 0);
    run(SILENCE_LIMIT_MS + CHECK_INTERVAL_MS);
    assert.equal(silent(), 1);
    watchdog.connected();
    run(SILENCE_LIMIT_MS + CHECK_INTERVAL_MS);
    assert.equal(silent(), 2);
});

test('a closed connection is never silent', () => {
    const {watchdog, run, silent} = setup();
    run(10 * SILENCE_LIMIT_MS);
    watchdog.connected();
    watchdog.disconnected();
    run(10 * SILENCE_LIMIT_MS);
    assert.equal(silent(), 0);
});

test('a frozen page does not count its own freeze as silence', () => {
    const {watchdog, run, silent, jump} = setup();
    watchdog.connected();
    jump(5 * SILENCE_LIMIT_MS);
    run(CHECK_INTERVAL_MS);
    assert.equal(silent(), 0, 'the late tick waits for the queued messages');
    run(SILENCE_LIMIT_MS + CHECK_INTERVAL_MS);
    assert.equal(silent(), 1, 'silence after the freeze still counts');
});
