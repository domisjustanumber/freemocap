/**
 * Shared utilities for async thunks that call the backend HTTP API.
 */
import {miniSerializeError, type SerializedError} from '@reduxjs/toolkit';

/** A model of the 409 `camera-unchecked` of skellycam's gate: `{device, product, name, camera_ids}`. */
export interface UncheckedCameraModel {device: string; product?: string | null; name?: string; camera_ids?: string[]}

/** A rejected thunk's error, with the models of a 409 `camera-unchecked` (ADR-E9BT). */
export type ThunkError = SerializedError & {models?: UncheckedCameraModel[]};

/** The error of a refused request: the server's sentence, its `code`, and the `models` of a 409 `camera-unchecked`. */
export function refusalError(message: string, answer: unknown): Error & {code?: string; models?: UncheckedCameraModel[]} {
    const detail = (answer as {detail?: {code?: unknown; models?: unknown}} | null)?.detail;
    return Object.assign(new Error(message), {
        code: typeof detail?.code === 'string' ? detail.code : undefined,
        ...(detail?.code === 'camera-unchecked' && Array.isArray(detail.models) ? {models: detail.models as UncheckedCameraModel[]} : {}),
    });
}

/** `serializeError` of a thunk whose refusal can carry the models of a 409 `camera-unchecked`. */
export const serializeRefusal = (error: unknown): ThunkError => {
    const models = (error as {models?: UncheckedCameraModel[]} | null)?.models;
    return {...miniSerializeError(error), ...(models ? {models} : {})};
};

export function describeError(details: unknown): string {
    if (typeof details === 'string') return details;
    if (Array.isArray(details)) return details.map(describeError).filter(Boolean).join('\n');
    if (details !== null && typeof details === 'object') {
        const entry = details as Record<string, unknown>;
        // This refusal has no message of the server, only its code and the run that holds the recording.
        if (entry.code === 'recording_busy') return 'The recording is in use by a run.';
        if (typeof entry.msg === 'string') {
            const path = Array.isArray(entry.loc) ? entry.loc.join('.') : '';
            return path ? `${path}: ${entry.msg}` : entry.msg;
        }
        for (const key of ['detail', 'message', 'error']) {
            if (entry[key] != null) {
                const description = describeError(entry[key]);
                if (description) return description;
            }
        }
        return JSON.stringify(details);
    }
    return details == null ? '' : String(details);
}

/**
 * The server's own words when it answered with a readable detail text, with no HTTP status. The status stays when the
 * answer has no such text: an empty body, a plain-text body of a proxy or a crash, JSON without a text field, or a text
 * that only repeats the status.
 * Read once: a failed response.json() also consumes a plain-text response body.
 */
export async function getDetailedErrorMessage(response: Response): Promise<string> {
    const baseError = `HTTP ${response.status}${response.statusText ? `: ${response.statusText}` : ''}`;
    let body: string;
    try {
        body = await response.text();
    } catch {
        return baseError;
    }
    let details: unknown;
    try {
        details = JSON.parse(body);
    } catch {
        // A proxy or server failure can return plain text instead of JSON.
        return body ? `${baseError}\n${body}` : baseError;
    }
    const description = describeError(details);
    if (!description || description === response.statusText) return baseError;
    // describeError gives the JSON itself for an object without a text field.
    return description.startsWith('{') ? `${baseError}\n${description}` : description;
}
