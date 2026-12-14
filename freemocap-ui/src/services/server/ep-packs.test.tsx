// Bundle with esbuild --bundle --platform=node --format=cjs, then node --test.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {
    EP_PACK_TEXT, packControls, packProgressText, packResultText, packSourceText, packStateText, requestEpPack, requestEpPackCancel,
} from './ep-packs';

const row = (source: string, state: string, more: {installed?: boolean | null; place?: string | null; download_bytes?: number} = {}) =>
    ({key: 'amdgpu', label: 'AMD GPU', description: 'Runs on an AMD GPU.', usable: false,
        install_hint: null, uses_gpu: true, devices: [], checks: [], source, state, ...more});

test('the controls are only for a Windows ML EP that a GPU here runs and that is offered; install only adds a missing one', () => {
    assert.deepEqual(packControls(row('windows-ml', 'not_installed')), {install: true, remove: true});
    assert.deepEqual(packControls(row('windows-ml', 'ready')), {install: false, remove: true});
    assert.deepEqual(packControls(row('windows-ml', 'not_ready')), {install: false, remove: true});
    assert.deepEqual(packControls(row('windows-ml', 'stale')), {install: false, remove: true});
    assert.equal(packControls(row('windows-ml', 'unsupported')), null);
    assert.equal(packControls(row('windows-ml', 'field_test')), null);
    assert.equal(packControls(row('builtin', 'builtin')), null);
    const {source: _source, state: _state, ...older} = row('windows-ml', 'not_installed');
    assert.equal(packControls(older), null);
});

test('a wheel pack (ADR-47T3): install a missing or stale pack, remove one from the EP store, nothing for a bundled pack', () => {
    assert.deepEqual(packControls(row('pypi', 'not_installed', {installed: false})), {install: true, remove: false});
    assert.deepEqual(packControls(row('azure', 'stale', {installed: true, place: 'store'})), {install: true, remove: true});
    assert.deepEqual(packControls(row('amd', 'ready', {installed: true, place: 'store'})), {install: false, remove: true});
    assert.deepEqual(packControls(row('pypi', 'not_ready', {installed: true, place: 'store'})), {install: false, remove: true});
    assert.equal(packControls(row('pypi', 'ready', {installed: true, place: 'bundled'})), null);
    assert.equal(packControls(row('pypi', 'unsupported', {installed: false})), null);
    assert.equal(packControls(row('pypi', 'field_test', {installed: false})), null);
    assert.equal(packControls(row('pypi', 'ready')), null);  // nothing to install, and no pack in the store to remove
    assert.equal(packSourceText(row('windows-ml', 'not_installed')), ' (Windows ML)');
    assert.equal(packSourceText(row('pypi', 'not_installed', {download_bytes: 1_234_000_000})), ' (download 1.2 GB)');
    assert.equal(packSourceText(row('pypi', 'stale', {download_bytes: 480_000_000})), ' (download 480 MB)');
    assert.equal(packSourceText(row('pypi', 'ready', {download_bytes: 480_000_000})), '');
    assert.equal(packStateText('stale'), 'an older version is installed');
    const run = (phase: string, bytes?: [number, number]) => packProgressText({action: 'install', execution_provider: 'gpu-ep', phase,
        ...(bytes ? {bytes_done: bytes[0], bytes_total: bytes[1]} : {})}, 'CUDA');
    assert.equal(run('download', [120_000_000, 450_000_000]), 'Installing CUDA: 120 MB of 450 MB downloaded');
    assert.equal(run('verify'), 'Installing CUDA: testing');
    assert.equal(packResultText({action: 'install', execution_provider: 'gpu-ep', result: 'done', reason: 'component-failed',
        message: 'The GPU JPEG decoder did not download'}, 'CUDA'),
        'CUDA installed, but a part of it did not install: The GPU JPEG decoder did not download. CUDA works without it.');
    assert.equal(packResultText({action: 'remove', execution_provider: 'gpu-ep', result: 'failed', reason: 'in-use'}, 'CUDA'),
        'CUDA is still in use. Restart FreeMoCap, then remove it again');
    assert.equal(EP_PACK_TEXT.confirmRemovePack('CUDA'), 'Remove CUDA? FreeMoCap deletes its downloaded files. You can install '
        + 'it again later.');
});

test('progress and results say what the server says, with "machine" for the computer', () => {
    assert.equal(packProgressText({action: 'install', execution_provider: 'amdgpu'}, 'AMD GPU'), 'Installing AMD GPU: starting');
    assert.equal(packProgressText({action: 'install', execution_provider: 'amdgpu', phase: 'download', fraction: 0.256}, 'AMD GPU'),
        'Installing AMD GPU: 26%');
    assert.equal(packProgressText({action: 'remove', execution_provider: 'amdgpu'}, 'AMD GPU'), 'Removing AMD GPU…');
    const result = (action: string, outcome: string, reason?: string, message?: string) =>
        packResultText({action, execution_provider: 'amdgpu', result: outcome, reason, message}, 'AMD GPU');
    assert.equal(result('install', 'done'), 'AMD GPU installed');
    assert.equal(result('install', 'cancelled'), 'Install of AMD GPU cancelled. Remove takes away anything it added.');
    assert.equal(result('install', 'failed', 'failed', 'The Windows ML package did not install'),
        'Install of AMD GPU failed: The Windows ML package did not install');
    assert.equal(result('install', 'error', 'OSError'), 'Install of AMD GPU could not run: OSError');
    assert.equal(result('remove', 'done'), 'AMD GPU removed');
    assert.equal(result('remove', 'done', 'was-present'),
        'AMD GPU removed from this app; its package was on this system before and stays');
    assert.equal(result('remove', 'failed', 'no-record'), 'Nothing to remove: no install of AMD GPU by this app is recorded');
    // Reason codes read as sentences, never as keys; a code with no sentence shows as sent.
    assert.equal(result('remove', 'failed', 'package-not-removed'), 'Remove of AMD GPU failed: Windows did not remove its package');
    assert.equal(result('remove', 'failed', 'package-not-removed, package-unknown'), 'Remove of AMD GPU failed: Windows did not '
        + 'remove its package; which package this app installed is not known, so nothing was removed');
    assert.equal(result('remove', 'failed', 'package-in-use'), 'Remove of AMD GPU failed: this app is still using its package; '
        + 'close FreeMoCap, start it again and run the removal before you use this EP');
    assert.equal(result('remove', 'error', 'thread-not-started'), 'Remove of AMD GPU could not run: the system could not start the work');
    const every = [EP_PACK_TEXT.confirmRemove('AMD GPU'), result('remove', 'done', 'was-present')].join(' ');
    assert.ok(!/\bPC\b|\bdevice\b/.test(every));
    assert.ok(renderToStaticMarkup(<p>{EP_PACK_TEXT.confirmRemove('AMD GPU')}</p>).includes('Remove AMD GPU?'));
});

test('a start posts to its route and gives the server reason of a refusal; cancel deletes', async () => {
    const calls: {url: string; method: string; body: unknown}[] = [];
    const answers = [new Response(JSON.stringify({action: 'install', execution_provider: 'amdgpu', phase: null, fraction: null}), {status: 202}),
        new Response(JSON.stringify({detail: {code: 'pipelines-running', message: 'The provider pack remove of AMD GPU cannot start while other work runs.'}}),
            {status: 409}),
        new Response(JSON.stringify({run: null}), {status: 200})];
    const request = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const call = input instanceof Request ? input : new Request(input, init);
        calls.push({url: call.url, method: call.method, body: call.method === 'DELETE' ? null : await call.json()});
        return answers.shift() as Response;
    }) as typeof fetch;
    assert.equal(await requestEpPack('http://server', 'install', 'amdgpu', request), null);
    assert.equal(await requestEpPack('http://server', 'remove', 'amdgpu', request), 'The provider pack remove of AMD GPU cannot start while other work runs.');
    await requestEpPackCancel('http://server', request);
    assert.deepEqual(calls, [
        {url: 'http://server/freemocap/certify/ep_pack/install', method: 'POST', body: {execution_provider: 'amdgpu'}},
        {url: 'http://server/freemocap/certify/ep_pack/remove', method: 'POST', body: {execution_provider: 'amdgpu'}},
        {url: 'http://server/freemocap/certify/ep_pack', method: 'DELETE', body: null}]);
});
