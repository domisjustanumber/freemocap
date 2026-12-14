import path from 'node:path';

/** skellytracker's two bundled folders (skellytracker ADR-S4T7 item 6): the EP packs and the model files of an offline installer. */
export const EP_BUNDLE_ENV_VAR = 'SKELLYTRACKER_EP_BUNDLE_DIR';
export const MODELS_ENV_VAR = 'SKELLYTRACKER_MODELS_DIR';

/**
 * The environment variables that give the server the bundled folders of this install (ADR-4RXT): `eps` and `models` in
 * the resources folder, when they exist. Each spawn child of the server inherits them. A variable that is set already
 * stays, so a developer can point the server at other folders. An online installer has neither folder and gets none.
 */
export function bundledFolderEnv(resourcesPath: string | undefined, env: Record<string, string | undefined>,
                                 isFolder: (folder: string) => boolean): Record<string, string> {
    const result: Record<string, string> = {};
    if (!resourcesPath) return result;
    for (const [variable, name] of [[EP_BUNDLE_ENV_VAR, 'eps'], [MODELS_ENV_VAR, 'models']] as const) {
        const folder = path.join(resourcesPath, name);
        if (!env[variable] && isFolder(folder)) result[variable] = folder;
    }
    return result;
}
