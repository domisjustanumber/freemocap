import {useCallback, useEffect, useState} from "react";
import {serverUrls} from "@/services";
import {useAppSelector} from "@/store/hooks";
import type {ExecutionProviderCatalog} from "@/types/execution-provider";
import {requestExecutionProviders} from "@/services/server/execution-providers";

export const NO_CATALOG: ExecutionProviderCatalog = {providers: [], detectorTakesExecutionProvider: {}, autoOffers: []};

/**
 * The server's EPs as skellytracker gives them, read again after a reconnect, a server change, the end of an EP install
 * or remove, and each `reload()` (an opt-in or a cleared failure). `loaded` is false until this server answered.
 */
export function useProviderCatalog() {
    const {isConnected, serverPid, certification} = useAppSelector(state => state.connection);
    const endpoint = serverUrls.getHttpUrl();
    const [loaded, setLoaded] = useState<{key: string; catalog: ExecutionProviderCatalog} | null>(null);
    const [reads, setReads] = useState(0);
    const key = `${endpoint}:${serverPid}:${isConnected}`;
    // An EP install or remove that ended changes the EPs: query them again (F15 step 5).
    const packEnded = certification?.last_pack_result ? JSON.stringify(certification.last_pack_result) : '';
    useEffect(() => {
        setLoaded(null);
        if (!isConnected) return;
        const controller = new AbortController();
        requestExecutionProviders(endpoint, controller.signal)
            .then(catalog => {
                if (!controller.signal.aborted) setLoaded({key, catalog});
            })
            .catch(error => {
                if (!controller.signal.aborted) console.warn("Could not query ONNX providers:", error);
            });
        return () => controller.abort();
    }, [endpoint, isConnected, serverPid, key, packEnded, reads]);
    const reload = useCallback(() => setReads(count => count + 1), []);
    // A failed query must not advertise unsupported providers.
    return {catalog: loaded?.key === key ? loaded.catalog : NO_CATALOG, loaded: loaded?.key === key, key, endpoint, reload};
}
