// True when a server already answers on the port. The auto-launch asks it before it starts a second server.
export async function serverAnswers(host: string, port: number, timeoutMs = 1000): Promise<boolean> {
    try {
        return (await fetch(`http://${host}:${port}/health`, {signal: AbortSignal.timeout(timeoutMs)})).ok;
    } catch {
        return false;
    }
}
