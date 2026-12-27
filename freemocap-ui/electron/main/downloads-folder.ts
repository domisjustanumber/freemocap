import fs from 'node:fs';
import path from 'node:path';

/** The folder of the tracking downloads in the data folder. Matches tracking_folders.py. */
export const DOWNLOADS_DIRNAME = 'downloads';

/** The real path of a file in the downloads folder. Any other path is an error, so the renderer cannot delete a recording. */
export function fileInDownloads(file: string, dataFolder: string): string {
    const real = fs.realpathSync(file);
    const inside = path.relative(fs.realpathSync(path.join(dataFolder, DOWNLOADS_DIRNAME)), real);
    if (!inside || inside.startsWith('..') || path.isAbsolute(inside) || !fs.statSync(real).isFile()) {
        throw new Error(`Not a file in the downloads folder: ${file}`);
    }
    return real;
}
