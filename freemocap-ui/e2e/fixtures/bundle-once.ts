// esbuild `build` once for each set of options in a worker process: the tests of a file share the bundle, not the page.
// The key holds the source of each plugin function, so use it only where a plugin reads no value of one test.
import {build, type BuildOptions, type BuildResult} from 'esbuild';

const bundles = new Map<string, Promise<BuildResult>>();

export function buildOnce<T extends BuildOptions>(options: T): Promise<BuildResult<T>> {
    const key = JSON.stringify(options, (_, value) => typeof value === 'function' ? String(value) : value);
    if (!bundles.has(key)) bundles.set(key, build(options).catch(error => {bundles.delete(key); throw error;}));
    return bundles.get(key)! as Promise<BuildResult<T>>;
}
