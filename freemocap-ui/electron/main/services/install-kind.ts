import fs from 'node:fs';
import path from 'node:path';
import {app} from 'electron';

/**
 * The install kind of this copy of the app, for the `install_kind` field of the start ping.
 *
 * Electron finds it at each start and gives it to the Python server in FREEMOCAP_INSTALL_KIND
 * (see python-server.ts). A value made at build time cannot do this job: the AppImage, the deb, the
 * snap and the Flatpak all package the same unpacked folder. The Python server finds `server-zip`,
 * `server-only` and `source` by itself when this variable is not set (see telemetry.py).
 */

/** Env var the Python server reads for the install kind. Matches telemetry.py. */
export const FREEMOCAP_INSTALL_KIND_ENV_VAR = 'FREEMOCAP_INSTALL_KIND';

export type InstallKind =
    | 'windows-exe'
    | 'windows-zip'
    | 'macos'
    | 'linux-appimage'
    | 'linux-deb'
    | 'linux-snap'
    | 'linux-flatpak'
    | 'source'
    | 'unknown';

export interface InstallFacts {
    platform: NodeJS.Platform;
    env: NodeJS.ProcessEnv;
    execPath: string;
    isPackaged: boolean;
    listDir: (dir: string) => string[];
}

/** The NSIS installer puts `Uninstall <productName>.exe` next to the app. The zip has no uninstaller. */
function hasNsisUninstaller(facts: InstallFacts): boolean {
    try {
        return facts.listDir(path.dirname(facts.execPath))
            .some(name => /^Uninstall .+\.exe$/i.test(name));
    } catch {
        return false;
    }
}

export function resolveInstallKind(facts: InstallFacts): InstallKind {
    if (!facts.isPackaged) return 'source';
    switch (facts.platform) {
        case 'win32':
            return hasNsisUninstaller(facts) ? 'windows-exe' : 'windows-zip';
        case 'darwin':
            // The dmg and the zip install the same .app, so the two cannot be told apart.
            return 'macos';
        case 'linux':
            if (facts.env.APPIMAGE) return 'linux-appimage';
            if (facts.env.SNAP) return 'linux-snap';
            if (facts.env.FLATPAK_ID) return 'linux-flatpak';
            if (facts.execPath.startsWith('/opt/')) return 'linux-deb';
            return 'unknown';
        default:
            return 'unknown';
    }
}

export function getInstallKind(): InstallKind {
    return resolveInstallKind({
        platform: process.platform,
        env: process.env,
        execPath: process.execPath,
        isPackaged: app.isPackaged,
        listDir: dir => fs.readdirSync(dir),
    });
}
