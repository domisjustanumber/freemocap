// Any part of the application can open the "Tracking downloads" window, for example the settings of a pipeline.
import type {Kind} from './library-view';

/** What the window shows first. `key` null is the default pipeline. */
export interface DownloadsTarget {kind: Kind | 'plugin'; key?: string | null}

let target: DownloadsTarget | null = null;
const listeners = new Set<() => void>();
const show = (next: DownloadsTarget | null) => {
    target = next;
    listeners.forEach(listener => listener());
};
export const openTrackingDownloads = (next: DownloadsTarget = {kind: 'pipeline'}) => show(next);
export const closeTrackingDownloads = () => show(null);
export const trackingDownloadsTarget = () => target;
export const subscribeToTrackingDownloads = (listener: () => void) => {
    listeners.add(listener);
    return () => {listeners.delete(listener);};
};
