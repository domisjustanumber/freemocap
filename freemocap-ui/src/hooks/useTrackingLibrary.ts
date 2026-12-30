import {useCallback, useEffect, useRef, useState} from 'react';
import {electronIpc} from '@/services/electron-ipc/electron-ipc';
import {cancelPipelineDownload, isDownloading, isProviderJob, requestPipelineDownload, requestPipelineSetup, type PipelineDownload} from '@/services/server/pipeline-setup';
import {
    removeAllDownloads, removeDownload, requestTrackingLibrary, type Removal, type RemovalResult, type TrackingLibraryAnswer,
} from '@/services/server/tracking-library';
import {useAppSelector} from '@/store/hooks';
import {DEFAULT_PIPELINE_SELECTION} from '@/types/pipeline-selection';

const POLL_MS = 1000;

/** A download that the user asked for. The server runs one at a time, so the others wait here. */
export interface DownloadRequest {
    /** The row that asked. */
    key: string;
    /** The ids of its model files, the key of its execution provider, `plugin:` with the name of a plugin, or the kind of any other job. */
    wants: string[];
    command: () => Promise<PipelineDownload>;
}

const message = (error: unknown) => error instanceof Error ? error.message : String(error);

/** Why something is still there. */
export function notRemoved({failed = []}: RemovalResult): string | null {
    if (!failed.length) return null;
    const names = failed.map(([name]) => name).join(', ');
    return failed.some(([, why]) => why === 'in-use') ? `${names}: another program or FreeMoCap still has it open. Restart FreeMoCap, then remove it.`
        : `Could not remove ${names}.`;
}

/** The list of the server, its running download, and the commands of the window. */
export function useTrackingLibrary() {
    const {isConnected, serverPid, trackingPipelines} = useAppSelector(state => state.connection);
    const [answer, setAnswer] = useState<TrackingLibraryAnswer | null>(null);
    const [download, setDownload] = useState<PipelineDownload | null>(null);
    const [queue, setQueue] = useState<DownloadRequest[]>([]);
    /** Why the download of a row failed, by the key of the row. */
    const [failures, setFailures] = useState<Record<string, string>>({});
    const [error, setError] = useState<string | null>(null);
    const [revision, setRevision] = useState(0);
    const asked = useRef<DownloadRequest | null>(null);
    const reload = useCallback(() => setRevision(value => value + 1), []);

    useEffect(() => {
        if (!isConnected) return;
        const controller = new AbortController();
        requestTrackingLibrary(controller.signal).then(result => {
            if (controller.signal.aborted) return;
            setAnswer(result);
            // This answer can be older than the download that just started.
            if (asked.current === null) setDownload(result.download);
        }).catch(reason => {
            if (!controller.signal.aborted) setError(message(reason));
        });
        return () => controller.abort();
    }, [isConnected, serverPid, revision, trackingPipelines]);

    const ended = useCallback((result: PipelineDownload | null) => {
        const request = asked.current;
        asked.current = null;
        const problem = result === null ? 'FreeMoCap’s server restarted, so this stopped. Start it again.'
            : result.state === 'failed' ? result.error ?? 'The download failed.' : null;
        if (request && problem) setFailures(all => ({...all, [request.key]: problem}));
        reload();
    }, [reload]);

    const downloading = isDownloading(download);
    useEffect(() => {
        if (!isConnected || !downloading) return;
        const controller = new AbortController();
        const timer = setInterval(() => {
            requestPipelineDownload(controller.signal).then(result => {
                if (controller.signal.aborted) return;
                setDownload(result);
                if (!isDownloading(result)) ended(result);
            }).catch(() => {}); // the next poll, or a reconnect, reads it again
        }, POLL_MS);
        return () => {clearInterval(timer); controller.abort();};
    }, [isConnected, downloading, ended]);

    // The next one of the queue starts when the server is free.
    useEffect(() => {
        if (!isConnected || downloading || asked.current || !queue.length) return;
        const [request, ...rest] = queue;
        asked.current = request;
        setQueue(rest);
        setDownload(null); // the one before must not look like the result of this one
        request.command().then(result => {
            setDownload(result);
            if (!isDownloading(result)) ended(result); // a small one can end before the first poll
        }).catch(reason => {
            asked.current = null;
            setFailures(all => ({...all, [request.key]: message(reason)}));
            reload();
        });
    }, [isConnected, downloading, queue, ended, reload, revision]);

    const start = useCallback((request: DownloadRequest) => {
        setFailures(({[request.key]: _, ...others}) => others);
        setQueue(all => all.some(item => item.key === request.key) ? all : [...all, request]);
    }, []);
    const cancel = useCallback((key: string) => {
        if (queue.some(item => item.key === key)) setQueue(all => all.filter(item => item.key !== key));
        else void cancelPipelineDownload().then(setDownload, reason => setError(message(reason)));
    }, [queue]);

    /** Run a command of the user, show its error, and read the list again. It returns false after an error. */
    const run = useCallback(async (command: () => Promise<unknown>): Promise<boolean> => {
        setError(null);
        try {
            await command();
            return true;
        } catch (reason) {
            setError(message(reason));
            return false;
        } finally {
            reload();
        }
    }, [reload]);

    const remove = useCallback((removal: Removal | null, trash: string[]) => run(async () => {
        const result = removal && await removeDownload(removal);
        for (const path of trash) await electronIpc?.fileSystem.trashDownload.mutate({path});
        // The server reads the pipelines again for each setup, so the menus lose the pipeline that went.
        if (trash.length) await requestPipelineSetup(DEFAULT_PIPELINE_SELECTION);
        const problem = result && notRemoved(result);
        if (problem) throw new Error(problem);
    }), [run]);
    const removeAll = useCallback(() => run(async () => {
        const problem = notRemoved(await removeAllDownloads());
        if (problem) throw new Error(problem);
    }), [run]);

    return {isConnected, answer, download, queue, failures, error, start, cancel, run, remove, removeAll};
}
export type TrackingLibraryControls = ReturnType<typeof useTrackingLibrary>;

export interface Progress {text: string; percent: number; canCancel: boolean}

/** What the button of a row shows while something that it wants is on its way. */
export function progressOf(key: string, wants: string[], download: PipelineDownload | null, queue: DownloadRequest[]): Progress | null {
    const running = isDownloading(download) && (download.kind === 'model_files' ? download.files.some(file => wants.includes(file))
        : wants.includes(isProviderJob(download) ? download.name ?? '' : download.kind === 'plugin' ? `plugin:${download.name}` : download.kind));
    if (running) {
        const percent = download.bytes_total ? Math.min(100, Math.round(100 * download.bytes_done / download.bytes_total)) : 0;
        const text = download.state === 'cancelling' ? 'Stopping…' : download.kind === 'execution_provider_check' ? 'Testing…'
            : download.phase === 'convert' ? 'Converting…' : download.phase !== null && download.phase !== 'download' ? 'Installing…' : download.bytes_total ? `Downloading ${percent}%` : 'Downloading…';
        return {text, percent, canCancel: download.state === 'running'};
    }
    const waiting = queue.find(item => item.key === key) ?? queue.find(item => item.wants.some(want => wants.includes(want)));
    return waiting ? {text: 'Waiting', percent: 0, canCancel: waiting.key === key} : null;
}
