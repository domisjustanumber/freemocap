import {test, expect, _electron as electron} from './fixtures/network-guard';
import {createServer} from 'vite';
import {build} from 'esbuild';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {defaultTake, writeTake} from '@skellycam/player/tests/fixtures/take.ts';

// A new recording opens in the shared player in Electron; a refused folder falls back to <video> (ADR-BDY2):
// - In Electron, a new recording (a skellycam take folder) opens in the shared player of `@skellycam/player`, in
//   the present playback page, with the present controls bar, timeline, recording browser, grid, keys and 3D viewport.
// - The page uses the shared player only when the take bridge of the preload exists, the selected source is
//   `synchronized`, the server host is local (`isLocalHost` of `serverUrls.getHost()`), and `openIfTake` of
//   `src/components/playback/take-route.ts` opens the folder. Else it uses the `<video>` player with no change.
// - The page decides the route again at each change of the recording folder or of the conditions (`useTakeRoute`).
//   An open that a newer change makes obsolete is closed and ignored. No earlier result and no saved error disables a
//   control.
// - When a folder does not open as a take, the page shows the `<video>` player and a one-line note with the reason
//   (i18n key `takeOpensInVideoPlayer`). A folder that is not a take gives no note.
// - `PlaybackPanes` mounts one pane: the video pane with `usePlaybackController`, or the take pane with
//   `useTakeController`. Only one controller and one key handler are mounted at a time. `useTakeController` gives the
//   same surface (`PlaybackSurface`) that the controls, the timeline, the status and the viewport read.
// - Frame k of the shared player is the freemocap frame index for a recording that freemocap made. `getRecordingTime`
//   gives `timestamps_s[k]` of the leader timeline, with k from `player.state.frame` at each call.
// - The display rate of a take is the count of the changes of `player.state.frame` that a screen refresh sees, for each
//   500 ms of play. It shows "—" while the player does not play.
// - Accepted limits: the buffer bar is empty for a take. The text that the tile draws zooms with the image. A tile can
//   show the row one later than frame k, because the player selects the image by time.
test('a take plays in the shared player, seeks and steps, and a refused folder falls back to video', async () => {
    test.setTimeout(120_000);
    const scratch = await mkdtemp(join(tmpdir(), 'take-playback-'));
    const FRAMES = 30;
    const takeA = writeTake(join(scratch, 'recordings'), defaultTake('take_a', 2, FRAMES)).dir;
    const takeB = writeTake(join(scratch, 'recordings'), defaultTake('take_b', 3, FRAMES)).dir;
    const outside = writeTake(join(scratch, 'outside'), defaultTake('take_c', 2, FRAMES)).dir;
    const out = join(scratch, 'electron');
    await build({preserveSymlinks: true, jsx: 'automatic', entryPoints: ['tools/take-electron.ts'], bundle: true, platform: 'node', format: 'cjs', external: ['electron'], outfile: join(out, 'main.cjs')});
    await build({preserveSymlinks: true, jsx: 'automatic', entryPoints: ['tools/take-preload.ts'], bundle: true, platform: 'node', format: 'cjs', external: ['electron'], outfile: join(out, 'take-preload.cjs')});
    const server = await createServer({configFile: false, root: resolve('prototypes/take-playback'), resolve: {preserveSymlinks: true, alias: {'@': resolve('src')}},
        server: {host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: {allow: [process.cwd()]}}});
    await server.listen();
    try {
        const app = await electron.launch({executablePath: process.env.FREEMOCAP_TEST_ELECTRON,
            args: [...(process.env.FREEMOCAP_TEST_DISABLE_GPU === '1' ? ['--disable-gpu'] : []), join(out, 'main.cjs'), `${server.resolvedUrls!.local[0]}?frames=${FRAMES}`],
            env: {...process.env, MEDIA_TEST: '1', TAKE_TEST_SCRATCH: scratch}});
        try {
            const page = await app.firstWindow();
            const open = (folder: string) => page.evaluate(f => (window as unknown as {setFolder(f: string): void}).setFolder(f), folder);
            const probe = <T,>(read: string) => page.evaluate(r => {
                const p = (window as unknown as {probe?: Record<string, unknown> & {getRecordingTime(): number | null}}).probe;
                return (r === 'time' ? p?.getRecordingTime() : p?.[r]) as T;
            }, read);
            const slider = page.locator('.playback-timeline-input');
            const counter = page.locator('.playback-timeline-frame-counter');
            await expect.poll(() => page.evaluate(() => 'setFolder' in window)).toBe(true);

            await open(takeA);
            await expect(page.locator('[data-testid="take-grid"] canvas')).toHaveCount(2);
            await expect.poll(() => probe<boolean>('allReady'), {timeout: 30_000}).toBe(true);
            await expect(page.locator('video')).toHaveCount(0);
            expect(await probe<number>('totalFrames')).toBe(FRAMES);

            await slider.fill('10');
            await expect(slider).toHaveValue('10');
            await expect(counter).toContainText(`Frame 10 / ${FRAMES}`);
            expect(await probe<number>('time')).toBeCloseTo(10 / 30 + 0.5, 9);
            await page.getByTitle('Next frame (→ / Shift+→ for 10)').click();
            await expect(slider).toHaveValue('11');
            await expect(counter).toContainText(`Frame 11 / ${FRAMES}`);
            expect(await probe<number>('time')).toBeCloseTo(11 / 30 + 0.5, 9);
            // the keys do not act while a button or the slider has the focus, as in the <video> player
            await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
            await page.keyboard.press('ArrowLeft');
            await expect(slider).toHaveValue('10');
            await page.keyboard.press('End');
            await expect(counter).toContainText(`Frame ${FRAMES - 1} / ${FRAMES}`);
            expect(await probe<number>('time')).toBeCloseTo((FRAMES - 1) / 30 + 0.5, 9);

            // outside the recordings folder and never picked: the <video> player with a note, no tile
            await open(outside);
            await expect(page.locator('[data-testid="take-note"]')).toContainText('folder not allowed');
            await expect(page.locator('video')).toHaveCount(1);
            await expect(page.locator('[data-testid="take-grid"]')).toHaveCount(0);

            // the next change of recording decides again: the next take opens and the note goes
            await open(takeB);
            await expect(page.locator('[data-testid="take-grid"] canvas')).toHaveCount(3);
            await expect.poll(() => probe<boolean>('allReady'), {timeout: 30_000}).toBe(true);
            await expect(page.locator('[data-testid="take-note"]')).toHaveCount(0);
            await expect(counter).toContainText(`Frame 0 / ${FRAMES}`);
            await page.getByTitle('Next frame (→ / Shift+→ for 10)').click();
            await expect(slider).toHaveValue('1');
            await expect(page.locator('#error')).toBeEmpty();
        } finally {await app.close();}
    } finally {
        await server.close();
        await rm(scratch, {recursive: true, force: true});
    }
});
