// Run: node src/components/realtime-processing/run-realtime-processing-tests.mjs
// The list view (ADR-KFW1): the Mocap processing window and the real-time processing settings share one list of all
// sections with fold-outs (`useSectionList` of section-list.tsx) beside the outline. A click in the outline folds the
// section out and scrolls it to the top of the list. The marked link of the outline follows the scroll position: it
// is the last section whose top is at or above the top of the list (`sectionAtTop`). Space under the last section
// lets each section reach the top. In the real-time settings, the list scrolls in its own area and the outline stays
// in view. A section with `folded` starts folded, and its settings mount only while it is folded out (the streaming
// outputs, whose panel asks the server). The click and the scroll are checked in e2e/section-list.spec.ts.
// The posthoc baseline in fixtures/processing-outline.posthoc.html is recorded by the same command with
// RECORD_BASELINE=1. Record it again only when the posthoc outline is meant to change.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {Provider} from 'react-redux';
// The store import follows the application entry order: the outline's posthoc switches read it.
import {store} from '@/store';
import ProcessingOutline from './processing-outline';
import {ProcessingInputsLocked} from './processing-run-controls';
import type {ProcessingSection} from './processing-sections';
import StageSection from './stage-section';
import {sectionAtTop, useSectionList} from './section-list';

// The tests run from freemocap-ui.
const BASELINE = 'src/components/mocap-setup/fixtures/processing-outline.posthoc.html';

/** Posthoc sections as the Mocap processing window passes them, without their settings. */
const POSTHOC: ProcessingSection[] = [
    {id: 'recording', number: null, title: 'Recording', stage: null, summary: null, content: null},
    {id: 'observations', number: 1, title: '2D tracking', stage: 'observations', summary: null, content: null},
    {id: 'triangulation', number: 2, title: 'Triangulation', stage: 'triangulation', summary: null, content: null},
];
/** The outline's rows, in order. */
const rows = (html: string): string[] => html.match(/<li [\s\S]*?<\/li>/g) ?? [];
/** The posthoc stage switch: the style guide's checkbox, its box alone, named by the section title. */
const stageSwitch = (title: string): string => `<label class="[^"]*\\bmp-checkbox\\b[^"]*"><input type="checkbox" aria-label="${title}"[^>]*/><p[^>]*></p></label>`;

test('posthoc outline markup is unchanged', () => {
    const html = renderToStaticMarkup(<ProcessingOutline sections={POSTHOC} active="observations" playback={false} states={null} onPick={() => {}}/>);
    if (process.env.RECORD_BASELINE === '1') fs.writeFileSync(BASELINE, `${html}\n`);
    assert.equal(html, fs.readFileSync(BASELINE, 'utf8').trimEnd());
});

test('own switches and states replace the posthoc ones', () => {
    const sections: ProcessingSection[] = [
        {id: 'triangulation', number: 2, title: 'Triangulation', stage: 'triangulation', summary: null, content: null,
            toggle: <input aria-label="Triangulation"/>, state: <span data-state="on"/>},
        {id: 'filtering', number: 3, title: 'Gap filling and filtering', stage: 'filtering', summary: null, content: null},
    ];
    const html = renderToStaticMarkup(<Provider store={store}>
        <ProcessingOutline sections={sections} active={null} playback states={null} onPick={() => {}}/>
    </Provider>);
    const [own, posthoc] = rows(html);
    assert.equal(own, '<li class="mp-outline-row"><input aria-label="Triangulation"/>'
        + '<button type="button" class="mp-outline-link" aria-label="Triangulation"><span class="mp-outline-number">2</span>Triangulation</button>'
        + '<span class="mp-outline-state"><span data-state="on"></span></span></li>');
    // The stage beside it brings neither, so the same outline draws its posthoc switch and outcome from the store.
    assert.match(posthoc, new RegExp(`^<li class="mp-outline-row">${stageSwitch('Gap filling and filtering')}<button `));
    assert.match(posthoc, /<\/button><span class="mp-outline-state">[^<]+<\/span><\/li>$/);
});

test('a list section header draws the own switch too', () => {
    const posthoc: ProcessingSection = {id: 'triangulation', number: 2, title: 'Triangulation', stage: 'triangulation', summary: null, content: null};
    const header = (section: ProcessingSection): string => renderToStaticMarkup(<Provider store={store}>
        <StageSection section={section} playback expanded onExpandedChange={() => {}}>{null}</StageSection>
    </Provider>).match(/<div class="settings-section-header mp-section-header">[\s\S]*?<\/div>/)?.[0] ?? '';
    const own = header({...posthoc, toggle: <input aria-label="Triangulation"/>});
    assert.ok(own.startsWith('<div class="settings-section-header mp-section-header"><input aria-label="Triangulation"/><button type="button" class="mp-section-title"'), own);
    assert.equal(own.match(/<input/g)?.length, 1, own);
    // Without one, the header draws the posthoc stage switch from the store.
    assert.match(header(posthoc), new RegExp(`^<div class="settings-section-header mp-section-header">${stageSwitch('Triangulation')}<button `));
});

test('items and key rows render only with controls', () => {
    const sections: ProcessingSection<'observations'>[] = [
        {id: 'observations', number: 1, title: '2D tracking', stage: null, summary: null, content: null, quick: <div data-quick="observations"/>,
            items: [{id: 'person', title: 'Person', toggle: <input aria-label="Person"/>, quick: <div data-quick="person"/>}]},
    ];
    const section = '<li class="mp-outline-row"><button type="button" class="mp-outline-link" aria-label="2D tracking">'
        + '<span class="mp-outline-number">1</span>2D tracking</button></li>';
    const item = '<li class="mp-outline-row mp-outline-item"><input aria-label="Person"/>'
        + '<button type="button" class="mp-outline-link" aria-label="Person">Person</button></li>';
    const keyRows = (id: string): string => `<li class="mp-outline-controls settings-layout"><div data-quick="${id}"></div></li>`;
    const outline = renderToStaticMarkup(<ProcessingOutline sections={sections} active={null} playback={false} states={null} onPick={() => {}}/>);
    assert.deepEqual(rows(outline), [section, item]);
    const menu = renderToStaticMarkup(<ProcessingOutline sections={sections} active={null} playback={false} states={null} onPick={() => {}} controls/>);
    assert.deepEqual(rows(menu), [section, keyRows('observations'), item, keyRows('person')]);
});

test('after sections go under afterTitle', () => {
    const sections: ProcessingSection<'cameras' | 'vmc' | 'lsl'>[] = [
        {id: 'cameras', number: null, title: 'Cameras', stage: null, summary: null, content: null},
        {id: 'vmc', number: null, title: 'VMC', stage: null, summary: null, content: null, after: true},
        {id: 'lsl', number: null, title: 'LSL', stage: null, summary: null, content: null, after: true},
    ];
    const html = renderToStaticMarkup(<ProcessingOutline sections={sections} active="vmc" playback={false} states={null} onPick={() => {}}
        afterTitle="Streaming outputs" label="Realtime processing sections"/>);
    assert.ok(html.startsWith('<nav class="mp-outline" aria-label="Realtime processing sections">'), html);
    const [pipeline, after, ...more] = html.split('<span class="mp-outline-heading">Streaming outputs</span>');
    assert.ok(after !== undefined && more.length === 0, html);
    assert.deepEqual(rows(pipeline).map(row => row.match(/aria-label="([^"]+)"/)?.[1]), ['Cameras']);
    assert.deepEqual(rows(after).map(row => row.match(/aria-label="([^"]+)"/)?.[1]), ['VMC', 'LSL']);
    assert.ok(!html.includes('After processing'), html);
});

test('the marked section is the last one whose top is at or above the top of the list', () => {
    const at = (tops: [string, number][], listTop = 100) => sectionAtTop(tops, listTop);
    // At the start, the first section is below the padding of the list: it is still the marked one.
    assert.equal(at([['a', 118], ['b', 400], ['c', 900]]), 'a');
    assert.equal(at([['a', -300], ['b', 40], ['c', 600]]), 'b');
    // A scroll position with a rounding of under 1 px.
    assert.equal(at([['a', -900], ['b', -500], ['c', 100.6]]), 'c');
});

test('a section with folded starts folded, and its settings mount only when it is folded out', () => {
    const sections: ProcessingSection<'tracking' | 'outputs'>[] = [
        {id: 'tracking', number: 1, title: '2D tracking', stage: null, summary: null, content: <p data-content="tracking"/>},
        {id: 'outputs', number: null, title: 'Streaming outputs', stage: null, summary: null, content: <p data-content="outputs"/>, folded: true},
    ];
    function List() { return useSectionList(sections, false).view; }
    const html = renderToStaticMarkup(<List/>);
    assert.ok(html.startsWith('<div class="mp-list settings-layout">'), html);
    assert.match(html, /aria-expanded="true"[^>]*>.*?2D tracking.*?<fieldset id="[^"]+" class="settings-section-body"><p data-content="tracking"><\/p><\/fieldset>/);
    assert.match(html, /aria-expanded="false"[^>]*>.*?Streaming outputs.*?<fieldset id="[^"]+" class="settings-section-body" hidden=""><\/fieldset>/);
    // Folded out, it mounts; a section without folded keeps its settings mounted while it is folded.
    const body = (section: ProcessingSection<'tracking' | 'outputs'>, expanded: boolean) => renderToStaticMarkup(
        <StageSection section={section} playback={false} expanded={expanded} onExpandedChange={() => {}}>{section.content}</StageSection>);
    assert.match(body(sections[1], true), /<p data-content="outputs">/);
    assert.match(body(sections[0], false), /hidden=""><p data-content="tracking">/);
});

test('the lock of the processing inputs disables each switch and the section settings (ADR-M90X, ADR-0V1T)', () => {
    const sections: ProcessingSection[] = [...POSTHOC,
        {id: 'blender', number: null, title: 'Blender', stage: null, summary: null, content: null},
        {id: 'exports', number: null, title: 'Exports', stage: null, summary: null, content: null}];
    const section: ProcessingSection = {id: 'triangulation', number: 2, title: 'Triangulation', stage: 'triangulation', summary: null,
        content: <p data-content="triangulation"/>};
    const render = (locked: boolean) => renderToStaticMarkup(<Provider store={store}><ProcessingInputsLocked.Provider value={locked}>
        <ProcessingOutline sections={sections} active={null} playback states={null} onPick={() => {}}/>
        <StageSection section={section} playback expanded onExpandedChange={() => {}}>{section.content}</StageSection>
    </ProcessingInputsLocked.Provider></Provider>);
    const switches = (html: string) => html.match(/<(input type="checkbox"|button[^>]*role="switch")[^>]*>/g) ?? [];
    const locked = render(true);
    assert.equal(switches(locked).length, 5, locked);
    assert.ok(switches(locked).every(item => /disabled=""/.test(item)), locked);
    assert.match(locked, /class="settings-section-body is-disabled" disabled="" inert=""><p data-content="triangulation">/);
    // Free, the stage switches follow the store alone and the settings take input.
    const free = render(false);
    assert.ok(switches(free).some(item => !/disabled=""/.test(item)), free);
    assert.match(free, /class="settings-section-body"><p data-content="triangulation">/);
});
