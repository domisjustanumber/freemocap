import {useCallback, useEffect, useState} from 'react';
import {requestPlugins, type PluginLaunch, type PluginList} from '@/services/server/plugins';
import {useAppSelector} from '@/store/hooks';

const POLL_MS = 500;

export const isRunning = (launch: PluginLaunch | null | undefined) => launch?.state === 'running' || launch?.state === 'cancelling';

/** The plugins and the launch of the server. `changed` is any value that changes when an install or a removal ends. */
export function usePlugins(changed: unknown) {
    const {isConnected, serverPid} = useAppSelector(state => state.connection);
    const [list, setList] = useState<PluginList | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [revision, setRevision] = useState(0);
    const running = isRunning(list?.launch);

    useEffect(() => {
        if (!isConnected) return;
        const controller = new AbortController();
        // Each answer is the whole state, so a poll that fails needs no repair: the next one shows what is true.
        const load = () => requestPlugins(controller.signal).then(result => {
            if (!controller.signal.aborted) setList(result);
        }, reason => {
            if (!controller.signal.aborted && !running) setError(reason instanceof Error ? reason.message : String(reason));
        });
        void load();
        const timer = running ? setInterval(() => void load(), POLL_MS) : undefined;
        return () => {clearInterval(timer); controller.abort();};
    }, [isConnected, serverPid, running, revision, changed]);

    /** Run a command of the user and show its error. It returns false after an error. */
    const run = useCallback(async (command: () => Promise<unknown>): Promise<boolean> => {
        setError(null);
        try {
            await command();
            return true;
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : String(reason));
            return false;
        } finally {
            setRevision(value => value + 1);
        }
    }, []);
    return {list, error, run};
}
