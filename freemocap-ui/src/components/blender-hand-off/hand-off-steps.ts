/** The steps of the Blender hand-off (ADR-VM15). Kept apart from the dialog so that a test can read them. */

export interface HandOffResult {
    addon_path: string;
    blender_version: string;
    recording_path: string;
    import_route: string;
    import_route_label: string;
    run_id?: number | null;
}

export interface HandOffStep {
    text: string;
    /** A value that the user sets in Blender. */
    value?: string;
    /** The value is a path to paste, so the dialog offers a Copy button. */
    copy?: boolean;
}

export const BLENDER_DOWNLOAD_URL = 'https://www.blender.org/download/';

export function fileName(path: string): string {
    return path.split(/[\\/]/).at(-1) ?? path;
}

export function handOffSteps(result: HandOffResult): HandOffStep[] {
    const version = result.blender_version;
    const steps: HandOffStep[] = [
        {text: `Install Blender ${version} if you do not have it. Other Blender versions do not accept this add-on file.`},
        {text: `In Blender, open Edit > Preferences > Get Extensions. Open the menu at the top right, choose "Install from Disk" and select ${fileName(result.addon_path)} in the recording folder.`},
        {text: 'In the 3D viewport, press N, click the FreeMoCap tab and open "Load FreeMoCap Data".'},
        {text: 'Set "FreeMoCap Recording Folder" to:', value: result.recording_path, copy: true},
        {text: 'Set "Import route" to:', value: result.import_route_label},
    ];
    if (result.import_route !== 'legacy_npy' && result.run_id !== null && result.run_id !== undefined) {
        steps.push({text: 'Set "Run" to:', value: String(result.run_id)});
    }
    steps.push({text: 'Click "Load Data". When the import is done, choose File > Save As and save the .blend file in the recording folder.'});
    return steps;
}
