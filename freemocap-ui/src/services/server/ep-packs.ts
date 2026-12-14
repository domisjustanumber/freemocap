import {createHttpClient} from '@freemocap/client/http';
import type {Certification} from '@freemocap/client';
import type {ExecutionProviderOption} from '@/types/execution-provider';
import {describeError} from '@/store/slices/thunk-helpers';
import {reasonText} from './execution-providers';

export type EpPackRun = NonNullable<Certification['pack_run']>;
export type EpPackResult = NonNullable<Certification['last_pack_result']>;
export type EpPackAction = 'install' | 'remove';

/** A size in MB or GB, as a download size is said. */
export const formatBytes = (bytes: number) => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;

export const WINDOWS_ML = 'windows-ml';
/** skellytracker's `PackStatus.source` of a wheel pack of its EP store (`cuda`, `trt-rtx`, `migraphx`). */
const PACK_SOURCES = ['pypi', 'azure', 'amd'];

/**
 * The Install and Remove controls of an EP (F15 step 5, F16, ADR-47T3): only for an EP of the Windows ML catalog or a
 * wheel pack of skellytracker's EP store, that a GPU here can run and that is not a field-test EP with no opt-in
 * (skellytracker never offers that one).
 * - Windows ML: Install only adds a missing package; Remove is always there, so a cancelled install can be cleared.
 * - Wheel pack: Install adds a missing pack or replaces a stale one; Remove only for a pack in the EP store. A pack in
 *   the bundled folder of an offline installer gets no controls.
 * Null: no controls.
 */
export function packControls({source, state, installed, place}: ExecutionProviderOption): {install: boolean; remove: boolean} | null {
    if (state === undefined || state === 'unsupported' || state === 'field_test') return null;
    if (source === WINDOWS_ML) return {install: state === 'not_installed', remove: true};
    if (!PACK_SOURCES.includes(source ?? '') || place === 'bundled') return null;
    const controls = {install: state === 'not_installed' || state === 'stale', remove: installed === true && place === 'store'};
    return controls.install || controls.remove ? controls : null;
}

/** What the row says after the EP's label: where a Windows ML EP comes from, and the download of a pack to install. */
export function packSourceText({source, state, download_bytes}: ExecutionProviderOption): string {
    if (source === WINDOWS_ML) return ' (Windows ML)';
    return (state === 'not_installed' || state === 'stale') && download_bytes ? ` (download ${formatBytes(download_bytes)})` : '';
}

/** Everything the controls say, in one place. "machine" is the computer (G1). */
export const EP_PACK_TEXT = {
    install: 'Install',
    update: 'Update',
    remove: 'Remove',
    cancel: 'Cancel install',
    keep: 'Keep',
    confirmRemove: (label: string) => `Remove ${label}? Windows removes the package that this app installed for it; a `
        + 'package that was on this system before stays.',
    confirmRemovePack: (label: string) => `Remove ${label}? FreeMoCap deletes its downloaded files. You can install it `
        + 'again later.',
    licence: '. Licence: ',
    couldNotStart: (action: EpPackAction) => `${action === 'install' ? 'Install' : 'Remove'} could not start: `,
} as const;

/** skellytracker's state of an EP with a pack, in words. */
export const packStateText = (state: string) => state === 'not_installed' ? 'not installed'
    : state === 'ready' ? 'installed' : state === 'stale' ? 'an older version is installed' : state.replace(/_/g, ' ');

const PACK_PHASE_TEXT: Record<string, string> = {hash: 'checking the files', unpack: 'unpacking', register: 'registering',
    verify: 'testing'};

/** The running install or remove: Windows ML's fraction as a percentage once it has one; the downloaded bytes of a
 *  wheel pack, then its other phases by name. */
export function packProgressText(run: EpPackRun, label: string): string {
    if (run.action !== 'install') return `Removing ${label}…`;
    if (run.bytes_total !== undefined && run.phase === 'download') {
        return `Installing ${label}: ${formatBytes(run.bytes_done ?? 0)} of ${formatBytes(run.bytes_total)} downloaded`;
    }
    if (run.phase !== undefined && PACK_PHASE_TEXT[run.phase]) return `Installing ${label}: ${PACK_PHASE_TEXT[run.phase]}`;
    return `Installing ${label}: ${run.fraction === undefined ? 'starting' : `${Math.round(run.fraction * 100)}%`}`;
}

/** How the last install or remove ended, from `certification.last_pack_result`. */
export function packResultText({action, result, reason, message}: EpPackResult, label: string): string {
    const verb = action === 'install' ? 'Install' : 'Remove';
    if (result === 'done') {
        if (action === 'install' && reason === 'component-failed') {
            return `${label} installed, but a part of it did not install${message ? `: ${message}` : ''}. ${label} works `
                + 'without it.';
        }
        if (action === 'install') return `${label} installed`;
        return reason === 'was-present'
            ? `${label} removed from this app; its package was on this system before and stays` : `${label} removed`;
    }
    if (result === 'cancelled') return `Install of ${label} cancelled. Remove takes away anything it added.`;
    if (result === 'failed' && action === 'remove' && reason === 'in-use') {
        return `${label} is still in use. Restart FreeMoCap, then remove it again`;
    }
    if (result === 'failed' && action === 'remove' && reason === 'no-record') {
        return `Nothing to remove: no install of ${label} by this app is recorded`;
    }
    // A remove can fail with several codes, joined by ", ".
    const why = (reason ?? result).split(', ').map(reasonText).join('; ');
    if (result === 'failed') return `${verb} of ${label} failed: ${message ?? why}`;
    return `${verb} of ${label} could not run: ${why}`;
}

/** Start an install or remove of one EP. Null when accepted, else the server's reason. */
export async function requestEpPack(baseUrl: string, action: EpPackAction, executionProvider: string,
    request: typeof fetch = fetch): Promise<string | null> {
    const responses = createHttpClient({baseUrl, fetch: request}).responses;
    const body = {body: {execution_provider: executionProvider}};
    const response = action === 'install'
        ? await responses.install_ep_pack_freemocap_certify_ep_pack_install_post(body)
        : await responses.remove_ep_pack_freemocap_certify_ep_pack_remove_post(body);
    if (response.ok) return null;
    const answer: unknown = await response.json().catch(() => null);
    return describeError(answer) || `HTTP ${response.status}`;
}

/** Ask a running install to stop; the server's state shows when and how it ended. */
export async function requestEpPackCancel(baseUrl: string, request: typeof fetch = fetch): Promise<void> {
    const response = await createHttpClient({baseUrl, fetch: request}).responses.cancel_ep_pack_freemocap_certify_ep_pack_delete({});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
}
