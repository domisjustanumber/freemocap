import {useMemo} from "react";
import {reportingOn} from "@skellycam/certify";
import {useAppSelector} from "@/store/hooks";
import type {ExecutionProviderName} from "@/types/execution-provider";
import {
    detectorShowsExecutionProvider, executionProviderOptions, menuDevices, pairToCheck,
} from "@/services/server/execution-providers";
import {executionProviderInfo} from "@/components/mocap-setup/execution-provider-info";
import {useQuickCheck} from "@/hooks/useQuickCheck";
import {useProviderCatalog} from "@/hooks/useProviderCatalog";
import {ModelFilesControl} from "@/services/server/model-files";
import type {ModelFilesSource} from "@/components/mocap-setup/model-files-note";

/** The server's EP choices, their explanation, and which detectors take an EP. Queried again after reconnects or server changes. */
export function useExecutionProviderOptions(selected: ExecutionProviderName | null) {
    const {isConnected, certification, modelDownload} = useAppSelector(state => state.connection);
    const {catalog, loaded, key, endpoint, reload} = useProviderCatalog();
    // Certify off (no relay address): no check markers, no quick check and no check texts (owner, 2026-12-17).
    const certifyOn = reportingOn(certification);
    const info = useMemo(() => executionProviderInfo(catalog.providers, certifyOn), [catalog, certifyOn]);
    const items = certifyOn ? certification?.items : undefined;
    const providerOf = (provider: ExecutionProviderName | null) => catalog.providers.find(({key}) => key === provider);
    const quickCheck = useQuickCheck(endpoint, key, certification);
    const modelFilesControl = useMemo(() => new ModelFilesControl(), []);
    return {
        /** The server's EPs as skellytracker gives them, in its order. */
        providers: catalog.providers,
        /** skellytracker's offers for its Auto recommendation on the server's host. */
        autoOffers: catalog.autoOffers,
        options: executionProviderOptions(selected, catalog.providers, items, certifyOn),
        /** Certify is on: the server has a relay address. */
        certifyOn,
        /** Read the EPs again, after an opt-in or a cleared failure. */
        reload,
        info,
        /** The server's row of an EP, as skellytracker gives it; undefined for Auto or a key it does not list. */
        providerOf,
        /** The GPUs of an EP the Device row shows, each marked with its state (F9), most VRAM first; none for Auto or an unknown key. */
        devicesOf: (provider: ExecutionProviderName | null) => menuDevices(providerOf(provider), items),
        /** The pair whose quick check choosing this EP and device asks for; undefined when the choice can run now. */
        pairToCheck: (provider: ExecutionProviderName | null, device: string | null) => pairToCheck(providerOf(provider), device, items),
        /** The server's EP certification state (null until it is known, and while disconnected). */
        certification,
        /** The quick-check prompt and the check this window started. */
        quickCheck,
        /** The model files of the RTMPose pipeline choice: this window's plan reads and the server's download (ADR-4YW3). */
        modelFiles: {control: modelFilesControl, endpoint, serverKey: key, isConnected, job: modelDownload} satisfies ModelFilesSource,
        /** The server's flag once it answers; before that, RTMW shows the row with Auto and the saved key. */
        takesExecutionProvider: (detector: string) =>
            detectorShowsExecutionProvider(loaded ? catalog.detectorTakesExecutionProvider : null, detector),
    };
}

export type ExecutionProviderChoices = ReturnType<typeof useExecutionProviderOptions>;
