import {fileURLToPath} from 'node:url';

export const clientRoot = fileURLToPath(new URL('../../packages/freemocap-client/', import.meta.url));

// Match only public exports. Serve source so linked-package build artifacts and
// Vite's dependency cache cannot hide edits from the development module graph.
export const clientAliases = Object.entries({
    '': 'index.ts',
    '/http': 'http.ts',
    '/images': 'images/index.ts',
    '/recording': 'recording/index.ts',
}).map(([suffix, entry]) => ({
    find: new RegExp(`^@freemocap/client${suffix}$`),
    replacement: fileURLToPath(new URL(`../../packages/freemocap-client/src/${entry}`, import.meta.url)),
}));

// The @skellycam links of package.json (ADR-9KFC). Vite must serve them from source: a pre-bundled copy in its cache
// keeps the old code after a change in ../skellycam, because the cache key is only the lock file and the config here.
export const skellycamPackages = ['@skellycam/cameras', '@skellycam/certify', '@skellycam/player', '@skellycam/style'];
