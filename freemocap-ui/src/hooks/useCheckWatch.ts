import {type CSSProperties, useEffect, useMemo, useReducer} from "react";
import type {CertificationRun} from "@/services/server/execution-providers";

/** No change of the running check in the server state for this long: the check is hung. */
export const HUNG_AFTER_MS = 180_000;

/** The running icon of a hung check: it stops turning. */
export const PAUSED: CSSProperties = {animationPlayState: 'paused'};

export type CheckAlarm = 'hung' | 'server-stopped' | null;

export const CHECK_WATCH_TEXT = {
    hung: 'The check hung: no progress for 3 minutes. Close FreeMoCap, then start it again and try again.',
    serverStopped: 'The server stopped. Close FreeMoCap, then start it again and try again.',
} as const;

/**
 * What the client observes now about a running check (ADR-3YWF). `run` is the running check of the current server
 * state, as text (null: no check runs); each change of it is progress. `hung`: connected, a check runs, and its run did
 * not change for `HUNG_AFTER_MS`. `server-stopped`: the connection is lost, and the last state before the loss had a
 * running check. Progress and a new connection clear each alarm; no alarm gates a request.
 */
export class CheckWatch {
    private run: string | null = null;
    private connected = false;
    private ranAtDrop = false;
    private hung = false;
    private timer?: ReturnType<typeof setTimeout>;

    constructor(private readonly changed: () => void = () => {}) {}

    observe(run: string | null, connected: boolean): void {
        const before = this.alarm();
        if (connected !== this.connected) this.ranAtDrop = !connected && this.run !== null;
        if (run !== this.run || connected !== this.connected || !connected || run === null) this.stop();
        this.run = run;
        this.connected = connected;
        if (connected && run !== null && this.timer === undefined && !this.hung) {
            this.timer = setTimeout(() => { this.timer = undefined; this.hung = true; this.changed(); }, HUNG_AFTER_MS);
        }
        if (this.alarm() !== before) this.changed();
    }

    stop(): void {
        clearTimeout(this.timer);
        this.timer = undefined;
        this.hung = false;
    }

    alarm(): CheckAlarm {
        return this.connected ? (this.hung ? 'hung' : null) : this.ranAtDrop ? 'server-stopped' : null;
    }
}

export function useCheckWatch(run: CertificationRun | null | undefined, connected: boolean): CheckAlarm {
    const [, rerender] = useReducer((count: number) => count + 1, 0);
    const watch = useMemo(() => new CheckWatch(rerender), []);
    const key = run ? JSON.stringify(run) : null;
    useEffect(() => watch.observe(key, connected), [watch, key, connected]);
    useEffect(() => () => watch.stop(), [watch]);
    return watch.alarm();
}
