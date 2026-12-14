// The shared list of the processing settings (ADR-KFW1), in the real-time processing settings: a click in the outline
// folds the section out and scrolls it to the top of the list, and the marked link follows the scroll position.
// No server and no camera.
import {test, expect} from './fixtures/network-guard';
import {build} from 'esbuild';
import {resolve} from 'node:path';

test.use({channel: process.env.PLAYWRIGHT_CHANNEL || undefined});

test('a click in the outline folds out and scrolls to the section, and the marked link follows the scroll', async ({page}) => {
    page.on('pageerror', error => {throw error;});
    // Every request is intercepted; this test cannot contact the user's server.
    await page.route('**/*', route => route.fulfill({contentType: 'text/html', body: '<div id="root"></div>'}));
    // The streaming outputs panel lists no protocol and no output.
    await page.route(/\/streaming\//, route => route.fulfill({json: []}));
    await page.setViewportSize({width: 1280, height: 800});
    await page.goto('https://section-list.test/');
    const bundle = await build({
        stdin: {contents: `
            import React from 'react';
            import {createRoot} from 'react-dom/client';
            import {Provider} from 'react-redux';
            import './src/index.css';
            import {store} from './src/store/store';
            import RealtimeProcessingSettings from './src/components/realtime-processing/RealtimeProcessingSettings';
            createRoot(document.getElementById('root')).render(
                <Provider store={store}><RealtimeProcessingSettings onClose={() => {}} /></Provider>);
        `, resolveDir: resolve('.'), loader: 'tsx'},
        bundle: true, write: false, outdir: 'section-list-bundle', format: 'esm',
        // The development-only benchmark rows read import.meta.env, which Vite gives and esbuild does not.
        define: {'import.meta.env.DEV': 'false'},
        loader: {'.yaml': 'text', '.svg': 'dataurl', '.png': 'dataurl', '.webp': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl'},
        alias: {'@': resolve('src')}, external: ['/images/*', '/fonts/*', '../images/splashmodal_art.webp', '../assets/icons/import-icon.svg'],
    });
    for (const file of bundle.outputFiles) {
        if (file.path.endsWith('.css')) await page.addStyleTag({content: file.text});
        else await page.addScriptTag({content: file.text, type: 'module'});
    }
    const dialog = page.getByRole('dialog', {name: 'Real-time processing settings', exact: true});
    const outline = dialog.getByRole('navigation', {name: 'Real-time processing stages'});
    const list = dialog.locator('.mp-list');
    const marked = outline.locator('.mp-outline-row.active .mp-outline-link');
    const section = (title: string) => list.locator(`section.mp-section[aria-label="${title}"]`);
    const top = async (title: string) => (await section(title).boundingBox())!.y - (await list.boundingBox())!.y;

    // Each section is in the list; the streaming outputs start folded.
    for (const title of ['2D tracking', 'Triangulation', 'Filtering and gap recovery', 'Skeleton reconstruction', 'Streaming outputs']) {
        await expect(section(title)).toHaveCount(1);
    }
    await expect(marked).toHaveAccessibleName('2D tracking');
    const outputsTitle = section('Streaming outputs').locator('.mp-section-title');
    await expect(outputsTitle).toHaveAttribute('aria-expanded', 'false');

    // The last section folds out and reaches the top of the list.
    await outline.getByRole('button', {name: 'Streaming outputs', exact: true}).click();
    await expect(outputsTitle).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => top('Streaming outputs')).toBeLessThan(2);
    await expect(marked).toHaveAccessibleName('Streaming outputs');
    await page.screenshot({path: test.info().outputPath('section-list-outputs.png')});

    // A scroll by hand moves the marked link; the outline stays in view.
    await list.evaluate(element => element.scrollTo({top: 0}));
    await expect(marked).toHaveAccessibleName('2D tracking');
    await list.evaluate((element, title) => {
        const target = element.querySelector(`section.mp-section[aria-label="${title}"]`) as HTMLElement;
        element.scrollTo({top: element.scrollTop + target.getBoundingClientRect().top - element.getBoundingClientRect().top + 4});
    }, 'Skeleton reconstruction');
    await expect(marked).toHaveAccessibleName('Skeleton reconstruction');
    await expect(outline.getByRole('button', {name: '2D tracking', exact: true})).toBeInViewport();
});
