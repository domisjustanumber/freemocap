// The decode and draw timings of the camera tiles go from the main window to the pipeline metrics window over a
// BroadcastChannel of the page origin, never through the server (skellycam capture-timings.md 8.7). The metrics window
// asks once per period; the main window switches its TileTimings on while a request is newer than the stale time, and
// sends all its summaries once per period. Each message is complete by itself.
import type {TileTimings, TileTimingSummary} from '@skellycam/player';

export const TILE_TIMINGS_CHANNEL = 'freemocap-tile-timings';
export const TILE_TIMINGS_PERIOD_MS = 1000;
export const TILE_TIMINGS_STALE_MS = 3000;

type ChannelMessage = {kind: 'want'} | {kind: 'summaries'; summaries: TileTimingSummary[]};

/** The main window's side without the channel: `want` at each request, `tick` once per period. */
export function tileTimingsShare(timings: TileTimings) {
    let wantedAtMs = -Infinity;
    return {
        want(nowMs: number): void {
            wantedAtMs = nowMs;
            timings.on = true;
        },
        /** The summaries to send, or null while no metrics window asks. */
        tick(nowMs: number): TileTimingSummary[] | null {
            if (nowMs - wantedAtMs > TILE_TIMINGS_STALE_MS) timings.on = false;
            return timings.on ? timings.takeSummaries() : null;
        },
    };
}

/** The main window: share `timings` with each metrics window. Returns the function that stops it. */
export function shareTileTimings(timings: TileTimings, periodMs = TILE_TIMINGS_PERIOD_MS): () => void {
    if (typeof BroadcastChannel === 'undefined') return () => {};
    const channel = new BroadcastChannel(TILE_TIMINGS_CHANNEL);
    const share = tileTimingsShare(timings);
    channel.onmessage = (event: MessageEvent<ChannelMessage>) => {
        if (event.data?.kind === 'want') share.want(Date.now());
    };
    const timer = setInterval(() => {
        const summaries = share.tick(Date.now());
        if (summaries) channel.postMessage({kind: 'summaries', summaries} satisfies ChannelMessage);
    }, periodMs);
    return () => {
        clearInterval(timer);
        channel.close();
        timings.on = false;
    };
}

/** The metrics window: ask for the tile summaries and give each set to `onSummaries`; null when none came for the
 *  stale time (no main window, or it stopped). Returns the function that stops it. */
export function watchTileTimings(onSummaries: (summaries: TileTimingSummary[] | null) => void,
                                 periodMs = TILE_TIMINGS_PERIOD_MS): () => void {
    if (typeof BroadcastChannel === 'undefined') return () => {};
    const channel = new BroadcastChannel(TILE_TIMINGS_CHANNEL);
    let receivedAtMs = -Infinity;
    channel.onmessage = (event: MessageEvent<ChannelMessage>) => {
        if (event.data?.kind !== 'summaries' || !Array.isArray(event.data.summaries)) return;
        receivedAtMs = Date.now();
        onSummaries(event.data.summaries);
    };
    const ask = () => {
        channel.postMessage({kind: 'want'} satisfies ChannelMessage);
        if (Date.now() - receivedAtMs > TILE_TIMINGS_STALE_MS) onSummaries(null);
    };
    ask();
    const timer = setInterval(ask, periodMs);
    return () => {
        clearInterval(timer);
        channel.close();
    };
}
