/** A folder name is unique only within its recording parent directory. */
export interface RecordingLocation {
    recordingId: string;
    recordingParentDirectory?: string | null;
}

export function recordingLocationKey(recordingId: string, parent?: string | null): string {
    return JSON.stringify([parent || null, recordingId]);
}

/** A full recording path as a comparable key: one separator, no trailing separator, a Windows drive path in lower case. */
export function recordingPathKey(path: string): string {
    const normalized = path.replaceAll('\\', '/').replace(/\/$/, '');
    return /^[a-z]:/i.test(normalized) ? normalized.toLowerCase() : normalized;
}

/** A server path as the person reads it: a Windows path (a drive or a share) has only `\`, each other path stays. The
 * UI joins folder names with `/`, which Windows accepts in a request, so use this only for the shown text. */
export function pathForDisplay(path: string): string {
    return /^([a-z]:|[\\/]{2})/i.test(path) ? path.replaceAll('/', '\\') : path;
}

/** Split a server filesystem path without assuming the browser's operating system. */
export function recordingLocationFromPath(path: string): RecordingLocation {
    const trimmed = path.replace(/[\\/]+$/, '');
    const separator = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
    if (separator < 0 || separator === trimmed.length - 1) throw new Error('Expected a full recording path');
    const recordingId = trimmed.slice(separator + 1);
    if (!recordingId || recordingId === '.' || recordingId === '..') throw new Error('Invalid recording folder');
    const parent = separator === 0 ? trimmed.slice(0, 1)
        : separator === 2 && trimmed[1] === ':' ? trimmed.slice(0, 3) : trimmed.slice(0, separator);
    return {recordingId, recordingParentDirectory: parent};
}

export function recordingQuery(parent?: string | null, values: Record<string, string> = {}): string {
    const parameters = new URLSearchParams(values);
    if (parent) parameters.set('recording_parent_directory', parent);
    const query = parameters.toString();
    return query ? `?${query}` : '';
}
