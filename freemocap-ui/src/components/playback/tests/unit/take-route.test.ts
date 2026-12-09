// The route of a recording folder to the shared player (ADR-BDY2). Node, with generated takes only.
// The take handler of the Electron main process allows each folder below `<base data folder>/recordings`, and each
// folder that the user picks in the folder dialog of the running app (`selectDirectory` of `electron/main/api.ts` calls
// `recordPick`). It reads the recordings folder at each open, so a change of the base data folder applies. A folder
// outside both falls back to `<video>`.
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {openIfTake} from '../../take-route.ts';
import {defaultTake, writeTake} from '../../../../player/tests/fixtures/take.ts';
import {nodeTakeFiles} from '../../../../player/tests/fixtures/node-take-files.ts';

test('a generated take opens in the shared player; an mp4 folder and a refused folder do not', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'take-route-'));
    try {
        const take = writeTake(root, defaultTake('t1', 2, 12));
        const opened = await openIfTake(take.dir, nodeTakeFiles);
        assert.ok('player' in opened, `the take opens: ${JSON.stringify(opened)}`);
        assert.equal(opened.player.state.frameCount, 12);
        assert.equal(opened.player.state.cameras.length, 2);
        await opened.player.close();

        const old = path.join(root, 'old', 'synchronized_videos');
        mkdirSync(old, {recursive: true});
        writeFileSync(path.join(old, 'camera_0.mp4'), new Uint8Array(64));
        let closed = false;
        const result = await openIfTake(path.dirname(old), async folder => {
            const files = await nodeTakeFiles(folder);
            return {...files, close: async () => void (closed = true)};
        });
        assert.deepEqual(result, {reason: null}, 'an mp4 folder is no take and no failure');
        assert.ok(closed, 'the route closes the files of a folder that is not a take');

        const refused = await openIfTake(take.dir, () =>
            Promise.reject(new Error("Error invoking remote method 'skellycam-take:open': Error: folder not allowed")));
        assert.deepEqual(refused, {reason: 'folder not allowed'});
    } finally {
        rmSync(root, {recursive: true, force: true});
    }
});
