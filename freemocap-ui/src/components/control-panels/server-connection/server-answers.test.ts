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
