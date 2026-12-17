import React, {useCallback, useMemo} from 'react';
import type {Certification, components} from '@freemocap/client';
import {serverUrls} from '@/services';
import {useAppSelector} from '@/store';
import {certifyIsOn, pairLabel} from '@/services/server/execution-providers';
import {
    CertifyAppProvider, certifyTexts, isLocalHost,
    type CertifyAppValues, type CertifyState, type HandInList, type PackagePlan, type ReportFile, type SendOutcome,
} from '@skellycam/certify';
import {ComponentDownloadsSection, FIRST_PIPELINE, useComponentDownloads} from './ComponentDownloads';
import {useProviderCatalog} from '@/hooks/useProviderCatalog';

/** freemocap's values of the certify screens of `@skellycam/certify`. */
export const APP_NAME = 'FreeMoCap';
export const CERTIFY_TEXTS = certifyTexts(APP_NAME);
/** The start check's packages, in the order they run; the table shows them before the plan arrives. */
export const START_CHECK_PACKAGES = ['skellycam', 'freemocap', 'skellytracker'] as const;

/** Opens the Certification dialog from anywhere (the button, a failed check's "File report"; decisions 23, 25 to 27). */
export const openCertification = () => window.dispatchEvent(new CustomEvent('open-certification'));

export function FreemocapCertifyApp({children}: {children: React.ReactNode}) {
    const {isConnected, serverPid, certification} = useAppSelector(state => state.connection);
    const blenderExePath = useAppSelector(state => state.blender?.blenderExePath ?? null);
    const endpoint = serverUrls.getHttpUrl();
    // Certify on: the model files and the EP pack of the default pipeline are offered above the start check, in a
    // wide dialog while they show. With certify off the "Download components" dialog of AppContent offers them.
    const downloads = useComponentDownloads(FIRST_PIPELINE, null, certifyIsOn(certification));
    const {catalog} = useProviderCatalog();
    const labelOf = useCallback((key: string) => catalog.providers.find(provider => provider.key === key)?.label ?? key, [catalog]);
    const value = useMemo((): CertifyAppValues => ({
        appName: APP_NAME, packages: START_CHECK_PACKAGES, httpBase: `${endpoint}/freemocap`,
        serverKey: `${endpoint}:${serverPid}:${isConnected}`, connected: isConnected, remote: !isLocalHost(serverUrls.getHost()),
        certification, startOptions: {blenderExePath}, onOpen: openCertification,
        beforeStartCheck: downloads.shows ? <ComponentDownloadsSection downloads={downloads} labelOf={labelOf}/> : undefined,
        dialogSize: downloads.shows ? 'lg' : 'md',
        pairLabel: pair => pairLabel(pair, certification?.items),
        startCheckOptional: `Checks the cameras and runs ${APP_NAME}'s own checks and the check of each GPU execution provider that have no reviewed result on this system.`,
    }), [endpoint, serverPid, isConnected, certification, blenderExePath, downloads, labelOf]);
    return <CertifyAppProvider value={value}>{children}</CertifyAppProvider>;
}

// The package's hand-written wire types against the generated client types: `tsc` fails when the server changes them.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const sameWire: [Same<PackagePlan, components['schemas']['PackagePlan']>, Same<HandInList, components['schemas']['HandInList']>,
    Same<ReportFile, components['schemas']['ReportFile']>, Same<SendOutcome, components['schemas']['SendOutcome']>] = [true, true, true, true];
void sameWire;
// freemocap's `certification` object holds the shared part (it also has its GPU fields).
export const certifyState = (certification: Certification): CertifyState => certification;
