const PREFIX = 'freemocap:';

/** The saved values that can send new output out of the base data folder: the folder of new recordings, and the
 * recording that Process writes into. */
const FOLDER_KEYS = ['recording.directory', 'activeRecording'];

/** While FREEMOCAP_BASE_FOLDER is set, such a value is not read and not changed. It is in force again without the variable. */
function isSuspended(key: string): boolean {
    return FOLDER_KEYS.includes(key) && typeof window !== 'undefined' && window.electronAPI?.baseDataFolderFromEnvironment === true;
}

export function loadFromStorage<T>(key: string, fallback: T): T {
    if (typeof localStorage === 'undefined' || isSuspended(key)) return fallback;
    const raw = localStorage.getItem(PREFIX + key);
    if (raw === null) return fallback;
    try {
        return JSON.parse(raw) as T;
    } catch {
        localStorage.removeItem(PREFIX + key);
        return fallback;
    }
}

export function saveToStorage<T>(key: string, value: T): void {
    if (typeof localStorage === 'undefined' || isSuspended(key)) return;
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
}
