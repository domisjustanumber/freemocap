/** The newest image frame that waits for the next pass of the frame loop, and the overlays of the recent frames. */
export interface PendingFrames<Payload> {
    ack: {current: number | null};
    payload: {current: Payload | null};
    overlays: {current: Map<number, unknown>};
}

/**
 * One pass of the live frame loop. The newest frame is acknowledged. While the display pause of @skellycam/cameras is
 * on, nothing is drawn: the newest payload waits, so a resume shows it, and the overlays older than 5 frames go,
 * because no present prunes them (ADR-RS8B).
 */
export function framePass<Payload>(pending: PendingFrames<Payload>, paused: boolean,
                                   acknowledge: (frameNumber: number) => void, present: (payload: Payload) => void): void {
    const ackFrameNumber = pending.ack.current;
    if (ackFrameNumber !== null) {
        acknowledge(ackFrameNumber);
        pending.ack.current = null;
        if (paused) for (const key of pending.overlays.current.keys()) {
            if (key < ackFrameNumber - 5) pending.overlays.current.delete(key);
        }
    }
    const payload = pending.payload.current;
    if (payload !== null && !paused) {
        pending.payload.current = null;
        present(payload);
    }
}
