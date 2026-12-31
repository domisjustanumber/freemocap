// A screen of a plugin is a flat JSON Schema (`specs/plugins/screens.md`). The server refuses each other form, and checks the answers.
import type {PluginScreen} from '@/services/server/plugins';

export interface FormField {
    type?: string; format?: string; title?: string; description?: string; default?: unknown;
    enum?: unknown[]; oneOf?: {const: unknown; title: string}[]; minimum?: number; maximum?: number; multipleOf?: number;
}
export type FieldKind = 'folder' | 'file' | 'hidden' | 'pick' | 'tick' | 'number' | 'text' | 'names';

export const fieldsOf = (screen: PluginScreen) => Object.entries((screen.form.properties ?? {}) as Record<string, FormField>);
export const isRequired = (screen: PluginScreen, name: string) => ((screen.form.required ?? []) as string[]).includes(name);
export const labelOf = (name: string, field: FormField) => field.title ?? name;

export function kindOf(field: FormField): FieldKind {
    if (field.enum || field.oneOf) return 'pick';
    if (field.format) return ({'directory-path': 'folder', 'file-path': 'file', password: 'hidden'} as const)[field.format] ?? 'text';
    return ({boolean: 'tick', integer: 'number', number: 'number', array: 'names'} as const)[field.type ?? ''] ?? 'text';
}

/** The options of a pick list. Their values are not always texts, so the menu uses the place in the list. */
export const optionsOf = (field: FormField) => field.oneOf?.map(option => ({value: option.const, label: option.title}))
    ?? (field.enum ?? []).map(value => ({value, label: String(value)}));

/** What a control holds: a tick is a boolean, and each other one is a text. */
export type Draft = Record<string, string | boolean>;

export function draftOf(screen: PluginScreen): Draft {
    return Object.fromEntries(fieldsOf(screen).map(([name, field]) => {
        const kind = kindOf(field), value = screen.values[name] ?? field.default;
        if (kind === 'tick') return [name, value === true];
        if (value === undefined || value === null) return [name, ''];
        if (kind === 'pick') return [name, String(Math.max(optionsOf(field).findIndex(option => option.value === value), -1)).replace('-1', '')];
        return [name, Array.isArray(value) ? value.join('\n') : String(value)];
    }));
}

/** The answers for the server. An empty control gives no answer, so an optional field stays open. */
export function answersOf(screen: PluginScreen, draft: Draft): Record<string, unknown> {
    return Object.fromEntries(fieldsOf(screen).flatMap(([name, field]) => {
        const kind = kindOf(field), given = draft[name];
        if (typeof given === 'boolean') return [[name, given]];
        if (kind === 'names') {
            // An empty line between two names stays: a detector can have a place with no class, and the plugin decides if that is allowed.
            const names = given.trimEnd() ? given.trimEnd().split('\n').map(line => line.trim()) : [];
            return names.length || isRequired(screen, name) ? [[name, names]] : [];
        }
        if (given === '') return [];
        return [[name, kind === 'pick' ? optionsOf(field)[Number(given)].value : kind === 'number' ? Number(given) : given]];
    }));
}
