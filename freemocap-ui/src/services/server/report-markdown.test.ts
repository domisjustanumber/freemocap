// Bundle with esbuild --bundle --platform=node --format=cjs, then node --test.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseInline, parseReportMarkdown, resultTone, warnedCameras} from './report-markdown';

const FILE = [
    '# Certify report', '',
    'Schema `skellycertify.report/1.1.0`, app freemocap 2.0.0, created 2026-11-20T03:32:53Z (UTC).', '',
    '**freemocap 2.0.0:** valid as evidence.',
    '**skellytracker 2.0.0:** not valid as evidence: cancelled.', '',
    '- OS: macOS 15.2', '- GPU: Apple M2 Pro', '',
    '| Module | Section | Result | Reason |', '|---|---|---|---|', '| skellycam | a \\| b | fail | |', '',
    '> <b>not html</b>', '',
    '## Data', '',
    '````json', '{"note": "```"}', '````', '',
].join('\n');

test('the report file reads as headings, lines, lists, tables, quotes and one fenced block', () => {
    assert.deepEqual(parseReportMarkdown(FILE), [
        {kind: 'heading', level: 1, text: 'Certify report'},
        {kind: 'paragraph', lines: ['Schema `skellycertify.report/1.1.0`, app freemocap 2.0.0, created 2026-11-20T03:32:53Z (UTC).']},
        {kind: 'paragraph', lines: ['**freemocap 2.0.0:** valid as evidence.', '**skellytracker 2.0.0:** not valid as evidence: cancelled.']},
        {kind: 'list', items: ['OS: macOS 15.2', 'GPU: Apple M2 Pro']},
        {kind: 'table', header: ['Module', 'Section', 'Result', 'Reason'], rows: [['skellycam', 'a | b', 'fail', '']]},
        {kind: 'quote', lines: ['<b>not html</b>']},
        {kind: 'heading', level: 2, text: 'Data'},
        {kind: 'code', language: 'json', text: '{"note": "```"}'},
    ]);
});

test('inline bold and code; anything else, HTML included, stays text', () => {
    assert.deepEqual(parseInline('**a b:** x `c` <i>y</i>'), [{kind: 'bold', text: 'a b:'}, {kind: 'text', text: ' x '},
        {kind: 'code', text: 'c'}, {kind: 'text', text: ' <i>y</i>'}]);
});

test('the component table of format 1.5.0 reads as a table of its own after the benchmark table', () => {
    const blocks = parseReportMarkdown(['| GPU | Module | Stage | ms/frame | FPS |', '|---|---|---|---|---|', '| - | CPU | tracking | 82.0 | 12.2 |', '',
        '| Module | Result |', '|---|---|', '| Data folder | pass |', '| Blender | record |', '', 'Cameras: not checked on this system.'].join('\n'));
    assert.deepEqual(blocks.slice(1), [{kind: 'table', header: ['Module', 'Result'], rows: [['Data folder', 'pass'], ['Blender', 'record']]},
        {kind: 'paragraph', lines: ['Cameras: not checked on this system.']}]);
});

// The pop-up colours the result cells only, its text stays the file's: pass green, fail red, the fail, partial or busy
// skip of a camera that the dialog shows as a warning yellow, and no colour for a note for the team (owner, Q306, Q312 to
// Q316; ADR-3BJ7).
test('result cells are coloured and a failed camera beside a passed one is a warning', () => {
    const file = (cameras: string[], checks: string[]) => parseReportMarkdown(['| Module | Result |', '|---|---|', '| Data folder | pass |', '',
        '| Camera | Result |', '|---|---|', ...cameras, '', 'Checks that did not pass:', '',
        '| Package | Module | Test | Result | Reason |', '|---|---|---|---|---|', ...checks].join('\n'));
    const tones = (blocks: ReturnType<typeof parseReportMarkdown>) => {
        const warned = warnedCameras(blocks);
        return blocks.flatMap(block => block.kind === 'table' ? [block.rows.map(row => row.map((_, index) => resultTone(block, row, index, warned) ?? '-').join(' '))] : []);
    };
    const c922 = '| skellycam | Logitech C922 | cam.0:rate | fail | no-mjpg-mode |';
    const usb = '| skellycam | USB Camera | cam.2:opens | not run | prior-check-failed |';
    assert.deepEqual(tones(file(['| Logitech C922 | fail |', '| Razer Kiyo Pro | pass |', '| USB Camera | partial |'], [c922, usb])), [
        ['- pass'], ['- warning', '- pass', '- warning'], ['- - - warning -', '- - - - -']]);
    assert.deepEqual(tones(file(['| Logitech C922 | fail |', '| Razer Kiyo Pro | skipped (busy) |'], [c922])), [
        ['- pass'], ['- fail', '- -'], ['- - - fail -']], 'no camera passed: a fail');
    assert.deepEqual(tones(file(['| USB Camera | partial |', '| Razer Kiyo Pro | skipped (busy) |'], [usb])), [
        ['- pass'], ['- warning', '- warning'], ['- - - - -']], 'no failed check: a warning (Q316)');
    assert.deepEqual(tones(file(['| Logitech C922 | partial |', '| Razer Kiyo Pro | fail |'],
        ['| skellycam | Logitech C922 | cam.0:native-jpeg:format | fail | no-native-jpeg |', '| skellycam | Razer Kiyo Pro | cam.1:rate | fail | rate-low |'])),
    [['- pass'], ['- -', '- warning'], ['- - - - -', '- - - warning -']], 'a camera with only a note for the team passed (Q314)');
    assert.deepEqual(tones(file(['| Logitech C922 | fail |', '| Razer Kiyo Pro | pass |'], [c922, '| skellycam | | group:take:finished | fail | take-error |'])),
        [['- pass'], ['- fail', '- pass'], ['- - - fail -', '- - - fail -']], 'a failed check of no camera keeps the fail');
});
