// Run: node src/components/realtime-processing/run-realtime-processing-tests.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileInDownloads} from '../../../electron/main/downloads-folder';

test('only a file in the downloads folder can go to the recycle bin', context => {
    const data = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'downloads-')));
    context.after(() => fs.rmSync(data, {recursive: true}));
    const pipelines = path.join(data, 'downloads', 'pipelines');
    fs.mkdirSync(pipelines, {recursive: true});
    const mine = path.join(pipelines, 'mine.pipeline.yaml'), recording = path.join(data, 'recording.mp4');
    fs.writeFileSync(mine, '');
    fs.writeFileSync(recording, '');
    assert.equal(fileInDownloads(mine, data), mine);
    for (const other of [recording, path.join(pipelines, '..', '..', 'recording.mp4'), pipelines, path.join(data, 'downloads')]) {
        assert.throws(() => fileInDownloads(other, data), /Not a file in the downloads folder/);
    }
    assert.throws(() => fileInDownloads(path.join(pipelines, 'gone.yaml'), data), /ENOENT/);
});
