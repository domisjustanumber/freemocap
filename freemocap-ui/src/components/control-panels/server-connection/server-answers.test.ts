// The auto-launch asks the port first (ADR-P9YK). Before the auto-launch starts the server, it sends one `GET /health`
// to `serverHost:serverPort` with a timeout of 1 s. When the request answers OK, it starts no server and leaves its
// fired flag unset, so a later need can launch. When the request fails or times out, it starts the server. The check
// reads the present state at the time of the launch: the auto-launch stores no result and does not gate on a failed
// connection. The fired flag of the auto-launch is one flag for the app, not one flag for each panel.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {serverAnswers} from './server-answers';

test('a server that answers /health is found, no answer and a timeout are not', async () => {
    const original = globalThis.fetch;
    try {
        let url = '';
        globalThis.fetch = async (input) => { url = String(input); return new Response('{}', {status: 200}); };
        assert.equal(await serverAnswers('localhost', 53117), true);
        assert.equal(url, 'http://localhost:53117/health');
        globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
        assert.equal(await serverAnswers('localhost', 53117), false);
        globalThis.fetch = (_, init) => new Promise((_, reject) =>
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
        assert.equal(await serverAnswers('localhost', 53117, 20), false);
    } finally {
        globalThis.fetch = original;
    }
});
