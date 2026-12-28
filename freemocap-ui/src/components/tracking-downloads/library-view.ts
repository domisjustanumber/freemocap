// What the "Tracking downloads" window shows of the list of the server. Each fact comes from the server; the texts are here.
import {megabytes} from '@/services/server/pipeline-setup';
import type {LibraryFile, LibraryModel, LibraryPipeline, LibraryProvider, Removal, TrackingLibrary} from '@/services/server/tracking-library';

export type Kind = 'pipeline' | 'model' | 'provider';
type LicensePart = NonNullable<LibraryModel['license']>['model']['parts'][number];

export interface Row {
    kind: Kind; key: string; name: string;
    /** One line under the name. */
    about: string;
    /** `part`: some of its files are on the computer. A pipeline that is `part` can run. */
    place: 'here' | 'part' | 'absent';
    experimental: boolean; madeByUser: boolean; isDefault: boolean; problem: string | null;
    source: string;
    license: string; use: string | null; useIsOpen: boolean; training: string | null;
    weightParts: LicensePart[]; trainingParts: LicensePart[];
    bytes: number; size: string; sizeNote: string;
    /** The ids of the files that a download gets. */
    missing: string[];
    action: 'download' | 'choose' | 'remove' | null;
    /** Why there is no action. */
    lock: string;
}

export const SOURCES: Record<string, string> = {
    builtin: 'Built in', prod: 'Production', experimental: 'Experimental', user: 'Added by you', part: 'Part of FreeMoCap', pack: 'Download',
};
export const KIND_NAMES: Record<Kind, [one: string, many: string]> = {
    pipeline: ['pipeline', 'pipelines'], model: ['model', 'models'], provider: ['execution provider', 'execution providers'],
};
const NOT_RECORDED: LicensePart = {id: 'none', terms: 'unknown'};
const NOT_KNOWN: LicensePart = {id: 'unknown', terms: 'unknown'};
const USES = {
    allowed: 'Commercial use allowed', 'not-allowed': 'Commercial use not allowed', check: 'Commercial use: check its terms', unknown: 'Commercial use not known',
};
const TRAINING = {
    open: 'Trained on open data', 'non-commercial': 'Trained on non-commercial data', custom: 'Trained on data with custom terms',
    unknown: 'Training data license not known',
};

/** SkellyTracker writes a description to follow a name, so it starts with a small letter. */
const sentence = (text: string) => text && text[0].toUpperCase() + text.slice(1);
const unique = <T,>(items: T[]) => [...new Set(items)];
export const joined = (items: string[]) => items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
export const counted = (count: number, [one, many]: [string, string]) => `${count} ${count === 1 ? one : many}`;
const total = (files: LibraryFile[]) => files.some(file => file.bytes === null) ? null : files.reduce((sum, file) => sum + file.bytes!, 0);
const sizeText = (files: LibraryFile[]) => {
    const bytes = total(files);
    return bytes === null || !files.length ? 'Size not known' : megabytes(bytes);
};
export const precisionName = (file: LibraryFile) => file.precision.toUpperCase();

export const licenseName = (id: string | undefined) => id === undefined || id === 'none' ? 'Not recorded' : id === 'unknown' ? 'Not known' : id;
const shortLicense = (model: LibraryModel) => model.license?.model.id.startsWith('LicenseRef-') ? 'Custom terms' : licenseName(model.license?.model.id);

/** The rule of the server for the id of an import, so the window can ask before the import replaces another one. */
const importId = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const isImported = (library: TrackingLibrary, name: string) => [...library.pipelines, ...library.models]
    .some(item => item.source === 'deeplabcut' && importId(item.name) === importId(name));

export const filesOf = (library: TrackingLibrary) => new Map(library.models.flatMap(model => model.files.map(file => [file.id, file] as const)));
const modelsOf = (library: TrackingLibrary, pipeline: LibraryPipeline) => library.models.filter(model => pipeline.models.includes(model.id));
const listed = (files: Map<string, LibraryFile>, ids: string[]) => ids.map(id => files.get(id)).filter(file => file !== undefined);

const licenses = (models: LibraryModel[], use: LibraryModel['commercial_use'], training: LibraryModel['training']) => ({
    license: unique(models.map(shortLicense)).join(', ') || 'Not recorded', use: USES[use], useIsOpen: use === 'allowed', training: TRAINING[training],
    weightParts: models.flatMap(model => model.license?.model.parts ?? [NOT_RECORDED]),
    trainingParts: models.flatMap(model => model.license?.datasets?.length ? model.license.datasets.flatMap(data => data.license.parts) : [NOT_KNOWN]),
});

const present = (files: Iterable<LibraryFile>) => new Set([...files].filter(file => file.place !== null).map(file => file.id));

/** The precisions that a run could use with these files. Empty for a pipeline whose models have no precisions. */
export function usablePrecisions(library: TrackingLibrary, pipeline: LibraryPipeline, here: Set<string>): string[] {
    const choices = modelsOf(library, pipeline).map(model => model.files.filter(file => pipeline.files.includes(file.id))).filter(files => files.length > 1);
    return unique(choices.flatMap(files => files.map(precisionName)))
        .filter(name => choices.every(files => files.some(file => precisionName(file) === name && here.has(file.id))));
}

/** True when a run can start with these files. The server has the same rule: each model has a file, and they share a precision. */
export function canRun(library: TrackingLibrary, pipeline: LibraryPipeline, here: Set<string>): boolean {
    const models = modelsOf(library, pipeline).map(model => model.files.filter(file => pipeline.files.includes(file.id)));
    return pipeline.problem === null && models.every(files => files.some(file => here.has(file.id)))
        && (models.every(files => files.length < 2) || usablePrecisions(library, pipeline, here).length > 0);
}

function pipelineRow(library: TrackingLibrary, files: Map<string, LibraryFile>, pipeline: LibraryPipeline): Row {
    const all = listed(files, pipeline.files), here = all.filter(file => file.place !== null), missing = all.filter(file => file.place === null);
    const place = pipeline.ready ? missing.length ? 'part' : 'here' : 'absent';
    const canGet = missing.length > 0 && missing.every(file => file.downloadable);
    const canRemove = pipeline.own_file !== null || (pipeline.ready && here.some(file => file.place === 'downloaded'));
    const precisions = usablePrecisions(library, pipeline, present(all));
    return {
        kind: 'pipeline', key: pipeline.key, name: pipeline.name, about: sentence(pipeline.description), place, experimental: pipeline.experimental,
        madeByUser: pipeline.made_by_user, isDefault: pipeline.is_default, problem: pipeline.problem, source: pipeline.channel,
        ...licenses(modelsOf(library, pipeline), pipeline.commercial_use, pipeline.training),
        bytes: total(all) ?? 0, size: sizeText(place === 'part' ? here : all), sizeNote: place === 'part' ? `${precisions.join(' and ')} only` : '',
        missing: missing.map(file => file.id),
        action: place === 'absent' && canGet ? 'download' : canRemove ? 'remove' : null,
        lock: missing.length || pipeline.problem !== null ? 'Not available' : 'Bundled',
    };
}

const FINDS: Record<string, string> = {object_detector: 'Finds the person', keypoint_detector: 'Finds the points of the person'};

function modelRow(model: LibraryModel): Row {
    const here = model.files.filter(file => file.place !== null), missing = model.files.filter(file => file.place === null);
    const sizes = unique(model.files.map(file => file.size)).length;
    const mine = here.some(file => file.place !== 'bundled') || (model.own_file ?? null) !== null;
    return {
        kind: 'model', key: model.id, name: model.name,
        about: model.finds.map(role => role === 'keypoint_detector' && model.point_count ? `Finds ${model.point_count} points` : FINDS[role] ?? role).join('. ')
            || 'A download whose description is gone',
        place: !here.length ? 'absent' : missing.length ? 'part' : 'here', experimental: model.experimental, madeByUser: model.made_by_user, isDefault: false,
        problem: model.problem, source: model.channel, ...licenses([model], model.commercial_use, model.training),
        bytes: total(here.length ? here : model.files) ?? 0, size: sizeText(here.length ? here : model.files),
        sizeNote: here.length && missing.length ? `${here.length} of ${model.files.length} files` : !here.length && sizes > 1 ? `${sizes} sizes` : '',
        missing: missing.map(file => file.id),
        action: here.length ? mine ? 'remove' : null : !missing.some(file => file.downloadable) ? mine ? 'remove' : null : sizes > 1 ? 'choose' : 'download',
        lock: here.length ? 'Bundled' : 'Not available',
    };
}

function providerRow(provider: LibraryProvider): Row {
    const part = provider.installed === null, here = provider.installed !== false;
    return {
        kind: 'provider', key: provider.key, name: provider.label, about: sentence(provider.description), place: here ? 'here' : 'absent',
        experimental: provider.experimental, madeByUser: false, isDefault: false, problem: null, source: part ? 'part' : 'pack',
        license: provider.licenses.length ? counted(provider.licenses.length, ['license page', 'license pages']) : 'Not recorded',
        use: null, useIsOpen: true, training: null, weightParts: [], trainingParts: [],
        bytes: here ? provider.disk_bytes : provider.download_bytes,
        size: part ? 'No download' : (here ? provider.disk_bytes : provider.download_bytes) ? megabytes(here ? provider.disk_bytes : provider.download_bytes) : 'Size not known',
        sizeNote: '', missing: [], action: part || provider.place === 'bundled' ? null : here ? 'remove' : 'download', lock: part ? 'Built in' : 'Bundled',
    };
}

export function rowsOf(library: TrackingLibrary, kind: Kind): Row[] {
    if (kind === 'model') return library.models.map(modelRow);
    if (kind === 'provider') return library.execution_providers.map(providerRow);
    const files = filesOf(library);
    return library.pipelines.map(pipeline => pipelineRow(library, files, pipeline));
}

// ---------- filters ----------

export interface Filters {
    show: 'all' | 'here' | 'absent';
    /** The sources and the licenses that the user switched off. */
    sources: string[]; licenses: string[];
    onlyNonCommercial: boolean;
    /** The licenses of the training data count too. */
    countTraining: boolean;
}
export const NO_FILTERS: Filters = {show: 'all', sources: [], licenses: [], onlyNonCommercial: false, countTraining: true};

const tagOf = (part: LicensePart) => part.id.startsWith('LicenseRef-') ? 'custom' : part.id;
const tagsOf = (row: Row, filters: Filters) => filters.countTraining ? [...row.weightParts, ...row.trainingParts] : row.weightParts;
const GROUPS = {allowed: 'Open licenses', 'not-allowed': 'Non-commercial', check: 'Other', unknown: 'Other'};

/** Each license of these rows, in its group, with how many rows have it. */
export function licenseGroups(rows: Row[], filters: Filters): {name: string; licenses: {tag: string; label: string; count: number}[]}[] {
    const found = new Map(rows.flatMap(row => tagsOf(row, {...filters, countTraining: true})).map(part => [tagOf(part), GROUPS[part.terms]]));
    return unique(Object.values(GROUPS)).map(name => ({name, licenses: [...found].filter(([, group]) => group === name).map(([tag]) => ({
        tag, label: tag === 'custom' ? 'Custom terms' : licenseName(tag), count: rows.filter(row => tagsOf(row, filters).some(part => tagOf(part) === tag)).length,
    })).sort((a, b) => a.label.localeCompare(b.label))})).filter(group => group.licenses.length > 0);
}

const passesLicense = (row: Row, filters: Filters) => row.kind === 'provider' || (
    !tagsOf(row, filters).some(part => filters.licenses.includes(tagOf(part)))
    && (!filters.onlyNonCommercial || tagsOf(row, filters).some(part => part.terms === 'not-allowed')));

export type LicenseMode = 'all' | 'open' | 'non-commercial' | 'own';
const closedLicenses = (rows: Row[], filters: Filters) => licenseGroups(rows, filters).filter(group => group.name !== GROUPS.allowed)
    .flatMap(group => group.licenses.map(license => license.tag));

/** The simple choice that these filters are: `own` when the user changed single licenses. */
export function licenseMode(rows: Row[], filters: Filters): LicenseMode {
    if (filters.onlyNonCommercial) return 'non-commercial';
    if (!filters.licenses.length) return 'all';
    const closed = closedLicenses(rows, filters);
    return closed.length === filters.licenses.length && closed.every(tag => filters.licenses.includes(tag)) ? 'open' : 'own';
}
export const withLicenseMode = (rows: Row[], filters: Filters, mode: string): Filters => ({
    ...filters, onlyNonCommercial: mode === 'non-commercial', licenses: mode === 'open' ? closedLicenses(rows, filters) : [],
});

/** The rows to show, and a sentence about the others. */
export function filterRows(rows: Row[], filters: Filters): {shown: Row[]; hidden: string} {
    const shown = rows.filter(row => (filters.show === 'all' || (filters.show === 'here' ? row.place !== 'absent' : row.place !== 'here'))
        && !filters.sources.includes(row.source) && passesLicense(row, filters));
    const count = rows.length - shown.length, byLicense = rows.filter(row => !passesLicense(row, filters)).length;
    if (!count) return {shown, hidden: ''};
    const why = byLicense === count ? ' by license' : byLicense ? `, ${byLicense} of them by license` : '';
    const training = shown.length || !byLicense || !filters.countTraining || filters.onlyNonCommercial ? ''
        : ' Their training data counts too. You can change that in Filters, under Advanced.';
    return {shown, hidden: `${shown.length ? '' : 'Nothing matches. '}${counted(count, KIND_NAMES[rows[0].kind])} ${count === 1 ? 'is' : 'are'} hidden${why}.${training}`};
}

// ---------- licenses in words ----------

/** What the licenses mean for the results of the user. It gives no legal advice. */
export function licenseNote(row: Row, one: boolean): string {
    if (row.use === USES.unknown && row.madeByUser) return 'License: unknown. You imported this model yourself. Check its license before you share it.';
    if (row.use === USES.unknown) return 'No license is on record, so ask its author before commercial use.';
    if (!row.useIsOpen) return `Read the license of ${one ? 'this model' : 'these models'} before commercial use. FreeMoCap’s own license puts no limit on your results.`;
    return `${one ? 'This model’s license' : 'The licenses of these models'} and FreeMoCap’s own ${one ? 'both ' : ''}allow commercial use of your results.`
        + (row.training === TRAINING['non-commercial'] ? ' Some of the training data is for non-commercial use only, and whether that affects the model is not settled in law.' : '');
}

// ---------- removal ----------

export interface RemovalPlan {
    title: string; intro: string;
    files: {name: string; size: string}[];
    notes: {text: string; caution: boolean}[];
    bytes: number;
    /** What the server deletes, and the files of the user that go to the recycle bin. */
    removal: Removal | null; trash: string[];
}

const fileLines = (library: TrackingLibrary, files: LibraryFile[]) => library.models.flatMap(model =>
    unique(model.files.filter(file => files.includes(file)).map(file => file.size)).map(size => {
        const group = model.files.filter(file => files.includes(file) && file.size === size);
        return {name: [model.name, size, group.length === 1 && group[0].precision ? precisionName(group[0]) : ''].filter(Boolean).join(', '), size: sizeText(group)};
    }));
const note = (text: string, caution = false) => ({text, caution});

/** Only the desktop application can move a file to the recycle bin. */
const ownFiles = (paths: string[], canTrash: boolean) => ({
    trash: canTrash ? paths : [],
    notes: !paths.length ? [] : [canTrash ? note(`Your own ${paths.length > 1 ? 'files go' : 'file goes'} to the recycle bin.`, true)
        : note(`Your own ${paths.length > 1 ? 'files stay. You can delete them' : 'file stays. You can delete it'} in the downloads folder.`)],
});

function pipelineRemoval(library: TrackingLibrary, pipeline: LibraryPipeline, canTrash: boolean): RemovalPlan {
    const files = filesOf(library), goes = listed(files, pipeline.removes);
    const nameOf = (id: string) => library.models.find(model => model.files.some(file => file.id === id))?.name ?? id;
    const names = (ids: string[]) => unique(ids.map(nameOf));
    const kept = names(pipeline.shares.map(([file]) => file));
    const users = unique(pipeline.shares.flatMap(([, keys]) => keys)).map(key => library.pipelines.find(other => other.key === key)?.name ?? key);
    const bundled = names(listed(files, pipeline.files).filter(file => file.place === 'bundled').map(file => file.id));
    const notes = [];
    if (kept.length) notes.push(note(`${joined(kept)} ${kept.length > 1 ? 'stay' : 'stays'}, because ${joined(users)} ${users.length > 1 ? 'use' : 'uses'} ${kept.length > 1 ? 'them' : 'it'} too.`));
    if (bundled.length) notes.push(note(`${joined(bundled)} ${bundled.length > 1 ? 'stay, because they' : 'stays, because it'} came with the installer.`));
    const own = ownFiles(pipeline.own_file ? [pipeline.own_file] : [], canTrash);
    const models = names(pipeline.removes).length;
    return {
        title: `Remove ${pipeline.name}?`, notes: [...notes, ...own.notes], files: fileLines(library, goes), bytes: total(goes) ?? 0,
        intro: models ? models > 1 ? 'These models go with it:' : 'This model goes with it:' : pipeline.own_file ? 'No model goes with it.' : 'There is nothing to remove, because other pipelines use all of its models.',
        removal: goes.length ? {pipeline: pipeline.key} : null, trash: own.trash,
    };
}

function modelRemoval(library: TrackingLibrary, model: LibraryModel, canTrash: boolean, only?: string): RemovalPlan {
    const goes = model.files.filter(file => (file.place === 'downloaded' || (canTrash && file.place === 'own')) && (only === undefined || file.id === only));
    const before = present(filesOf(library).values()), after = new Set([...before].filter(id => !goes.some(file => file.id === id)));
    const running = library.pipelines.filter(pipeline => canRun(library, pipeline, before));
    const stopped = running.filter(pipeline => !canRun(library, pipeline, after)).map(pipeline => pipeline.name);
    const notes = [];
    if (stopped.length) notes.push(note(`${joined(stopped)} ${stopped.length > 1 ? 'stop' : 'stops'} working without ${goes.length > 1 ? 'these files' : 'this file'}.`, true));
    const fewer = new Map<string, string[]>();
    for (const pipeline of running.filter(item => canRun(library, item, after))) {
        const left = usablePrecisions(library, pipeline, after);
        if (left.length < usablePrecisions(library, pipeline, before).length) fewer.set(left.join(' and '), [...fewer.get(left.join(' and ')) ?? [], pipeline.name]);
    }
    for (const [precision, names] of fewer) notes.push(note(`${joined(names)} then ${names.length > 1 ? 'run' : 'runs'} with ${precision} only.`));
    const bundled = model.files.filter(file => file.place === 'bundled').length;
    if (bundled && only === undefined) notes.push(note(`${counted(bundled, ['file', 'files'])} that came with the installer ${bundled > 1 ? 'stay' : 'stays'}.`));
    // The description of an own model is only of use beside its files.
    const own = goes.filter(file => file.place === 'own').map(file => file.path);
    const last = model.files.every(file => file.place === null || goes.includes(file));
    const kept = ownFiles(model.own_file && last ? [...own, model.own_file] : own, canTrash);
    const downloaded = goes.filter(file => file.place === 'downloaded').map(file => file.id);
    return {
        title: `Remove ${model.name}?`, intro: '', files: fileLines(library, goes), notes: [...notes, ...kept.notes], bytes: total(goes) ?? 0,
        removal: downloaded.length ? {files: downloaded} : null, trash: kept.trash,
    };
}

export function removalPlan(library: TrackingLibrary, kind: Kind, key: string, canTrash: boolean, only?: string): RemovalPlan | null {
    if (kind === 'pipeline') {
        const pipeline = library.pipelines.find(item => item.key === key);
        return pipeline ? pipelineRemoval(library, pipeline, canTrash) : null;
    }
    if (kind === 'model') {
        const model = library.models.find(item => item.id === key);
        return model ? modelRemoval(library, model, canTrash, only) : null;
    }
    const provider = library.execution_providers.find(item => item.key === key);
    return provider ? {
        title: `Remove ${provider.label}?`, intro: '', files: [], bytes: provider.disk_bytes, trash: [], removal: {execution_provider: key},
        notes: [note('Tracking then uses the next best execution provider on this computer.', true)],
    } : null;
}

export const converterRemoval = ({deeplabcut_converter}: TrackingLibrary): RemovalPlan => ({
    title: 'Remove the DeepLabCut converter?', intro: '', files: [], bytes: deeplabcut_converter.disk_bytes, trash: [], removal: {deeplabcut_converter: true},
    notes: [note('The projects that you imported stay. The next import downloads the converter again.')],
});

/** What "Delete all downloads" deletes and keeps. */
export function storageOf(library: TrackingLibrary) {
    const files = library.models.flatMap(model => model.files);
    const bytes = (place: string) => files.filter(file => file.place === place).reduce((sum, file) => sum + (file.bytes ?? 0), 0);
    const providers = (place: string) => library.execution_providers.filter(item => item.place === place).reduce((sum, item) => sum + item.disk_bytes, 0);
    const downloads = [{name: 'Downloaded models', bytes: bytes('downloaded')}, {name: 'Execution providers', bytes: providers('downloaded')},
        {name: 'DeepLabCut converter', bytes: library.deeplabcut_converter.installed ? library.deeplabcut_converter.disk_bytes : 0}].filter(item => item.bytes > 0);
    const bundled = bytes('bundled') + providers('bundled'), own = bytes('own');
    const downloaded = downloads.reduce((sum, item) => sum + item.bytes, 0);
    return {downloads, downloaded, bundled, own, total: downloaded + bundled + own};
}
