/** The kind of install that runs the app (ADR-22S3). The browser build has no install. */
export type InstallKind = 'snap' | 'flatpak' | 'appimage' | 'deb' | 'other' | 'browser';

export function currentInstallKind(): InstallKind {
    if (typeof window === 'undefined' || !window.electronAPI) return 'browser';
    return (window.electronAPI.installKind as InstallKind | undefined) ?? 'other';
}

/** In the snap and the Flatpak, the app cannot start the Blender of the user. The user
 * imports the recording in Blender with the hand-off dialog. */
export function isSandboxedInstall(kind: InstallKind = currentInstallKind()): boolean {
    return kind === 'snap' || kind === 'flatpak';
}
