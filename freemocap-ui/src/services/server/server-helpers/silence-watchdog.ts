// A socket can stay open after its server stops (a blocked event loop, a hung shutdown): no close event comes, and
// the UI kept "Connected" and the last frames for 30 s or more. The server sends `progress` to each connection every
// 0.5 s (`_posthoc_progress_sender` in websocket_server.py), but a healthy server that loads its models can send nothing
// for almost 10 s. So 15 s with no message means that the server is gone (ADR-TPG7).
export const SILENCE_LIMIT_MS = 15000;
export const CHECK_INTERVAL_MS = 1000;

export interface SilenceWatchdog {
    connected(): void;
    disconnected(): void;
    message(): void;
    tick(): void;
}

/** Calls `onSilent` once when an open connection gets no message for `SILENCE_LIMIT_MS`. Call `tick` every
 *  `CHECK_INTERVAL_MS`. */
export function createSilenceWatchdog(onSilent: () => void, now: () => number = () => performance.now()): SilenceWatchdog {
    let armed = false;
    let lastMessage = now();
    let lastTick = lastMessage;
    return {
        connected() { armed = true; lastMessage = lastTick = now(); },
        disconnected() { armed = false; },
        message() { lastMessage = now(); },
        tick() {
            const time = now();
            // A late tick means this page was frozen or throttled: its queued messages are not late, so wait again.
            if (time - lastTick > 2 * CHECK_INTERVAL_MS) lastMessage = time;
            lastTick = time;
            if (armed && time - lastMessage > SILENCE_LIMIT_MS) {
                armed = false;
                onSilent();
            }
        },
    };
}
