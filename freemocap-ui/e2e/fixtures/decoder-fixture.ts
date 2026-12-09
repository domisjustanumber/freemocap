import {existsSync, mkdtempSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

/** The numbered B-frame video: the copy in .test-artifacts, else a new one that create_decoder_fixture.py makes. */
export function decoderFixture(): string {
    const shared = resolve('../.test-artifacts/decoder-fixtures/numbered-bframes.mp4');
    if (existsSync(shared)) return shared;
    // One folder for each call: parallel workers never read a file that another worker still writes.
    const folder = mkdtempSync(join(tmpdir(), 'decoder-fixture-'));
    const python = process.env.FREEMOCAP_TEST_PYTHON ?? resolve(process.platform === 'win32' ? '../.venv/Scripts/python.exe' : '../.venv/bin/python');
    execFileSync(python, ['-B', resolve('e2e/fixtures/create_decoder_fixture.py'), '--output-dir', folder], {cwd: resolve('..'), windowsHide: true});
    return join(folder, 'numbered-bframes.mp4');
}
