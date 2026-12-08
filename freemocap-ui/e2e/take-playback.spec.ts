import {test, expect, _electron as electron} from '@playwright/test';
import {createServer} from 'vite';
import {build} from 'esbuild';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {defaultTake, writeTake} from '../src/player/tests/fixtures/take';

// A new recording opens in the shared player in Electron; a refused folder falls back to <video> (ADR-BDY2).
test('a take plays in the shared player, seeks and steps, and a refused folder falls back to video', async () => {
    test.setTimeout(120_000);
    const scratch = await mkdtemp(join(tmpdir(), 'take-playback-'));
    const FRAMES = 30;
    const takeA = writeTake(join(scratch, 'recordings'), defaultTake('take_a', 2, FRAMES)).dir;
    const takeB = writeTake(join(scratch, 'recordings'), defaultTake('take_b', 3, FRAMES)).dir;
    const outside = writeTake(join(scratch, 'outside'), defaultTake('take_c', 2, FRAMES)).dir;
    const out = join(scratch, 'electron');
    await build({entryPoints: ['tools/take-electron.ts'], bundle: true, platform: 'node', format: 'cjs', external: ['electron'], outfile: join(out, 'main.cjs')});
    await build({entryPoints: ['tools/take-preload.ts'], bundle: true, platform: 'node', format: 'cjs', external: ['electron'], outfile: join(out, 'take-preload.cjs')});
    const server = await createServer({configFile: false, root: resolve('prototypes/take-playback'), resolve: {alias: {'@': resolve('src')}},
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
