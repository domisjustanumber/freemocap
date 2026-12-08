// The route of a recording folder: a skellycam take opens in the shared player, each other folder in the <video>
// player. It runs in Electron only, where the take bridge of the preload exists.
import {electronTakeFiles, isTakeFolder, openTake} from '../../player/index.ts';
import type {TakeFiles, TakePlayer} from '../../player/index.ts';

/** True when the preload exposes the take bridge of the shared player. */
export const hasTakeBridge = () => 'skellycamTake' in globalThis;

/** The opened player, or the reason why the folder stays on the <video> player. `reason` is null for a folder that is
 * not a take (an older recording or an mp4 folder): that is no failure. */
export async function openIfTake(folderPath: string, openFiles: (folder: string) => Promise<TakeFiles> = electronTakeFiles):
    Promise<{player: TakePlayer} | {reason: string | null}> {
    let files;
    try {
        files = await openFiles(folderPath);
    } catch (e) {
        // the main process sends "Error invoking remote method '...': Error: folder not allowed"
        return {reason: String(e).replace(/^.*Error: /, '')};
    }
    try {
        if (!(await isTakeFolder(files))) {
            await files.close();
            return {reason: null};
        }
        return {player: await openTake(files)};
    } catch (e) {
        await files.close();
        return {reason: String(e).replace(/^.*Error: /, '')};
    }
}
