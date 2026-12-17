// The whole app from source, without the Electron plugin of vite.config.ts, for the specs where the page plays the
// server. One Vite server for each worker process; each test opens its own page on it, so no page state is shared.
// Each worker has its own cache folder: two servers that write one cache at the same time fail on Windows. The folder
// stays from run to run, so the dependency optimization is cold only in the first run.
import {resolve} from 'node:path';
import type {ViteDevServer} from 'vite';
import {skellycamPackages} from '../../tools/local-client.mjs';

let server: Promise<ViteDevServer> | undefined;

/** The URL of the app server of this worker. The first call starts it; it stops with the worker process. */
export async function appUrl(): Promise<string> {
    server ??= (async () => {
        const {createServer} = await import('vite');
        const react = (await import('@vitejs/plugin-react')).default;
        const started = await createServer({configFile: false, root: resolve('.'), logLevel: 'error',
            cacheDir: resolve(`node_modules/.vite-e2e/worker-${process.env.TEST_PARALLEL_INDEX ?? 0}`),
            resolve: {preserveSymlinks: true, alias: {'@': resolve('src')}}, plugins: [react()],
            optimizeDeps: {exclude: skellycamPackages},
            server: {host: '127.0.0.1', port: 0, hmr: false, watch: null}});
        await started.listen();
        return started;
    })().catch(error => {server = undefined; throw error;});
    return (await server).resolvedUrls!.local[0];
}
