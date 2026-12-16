// esbuild `build` once for each set of options in a worker process: the tests of a file share the bundle, not the page.
// The key holds the source of each plugin function, so use it only where a plugin reads no value of one test.
import {build, type BuildOptions, type BuildResult} from 'esbuild';

const bundles = new Map<string, Promise<BuildResult>>();

export function buildOnce<T extends BuildOptions>(options: T): Promise<BuildResult<T>> {
    const key = JSON.stringify(options, (_, value) => typeof value === 'function' ? String(value) : value);
    // The linked @skellycam packages take React from this app, and their JSX has no tsconfig here (ADR-9KFC). A bundle
    // with no output path drops the CSS that a shared component imports.
    const linked: BuildOptions = {preserveSymlinks: true, jsx: 'automatic', ...options,
        ...(options.outdir || options.outfile ? {} : {loader: {'.css': 'empty', ...options.loader}})};
    if (!bundles.has(key)) bundles.set(key, build(linked).catch(error => {bundles.delete(key); throw error;}));
    return bundles.get(key)! as Promise<BuildResult<T>>;
}
