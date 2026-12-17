import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {ToggleComponent} from '@skellycam/style';

test('a toggle is a switch button that its text names, so a keyboard and a screen reader can use it', () => {
    const button = (html: string) => html.match(/^<button[^>]*>/)?.[0] ?? '';
    const on = renderToStaticMarkup(<ToggleComponent text="Log pipeline times" isToggled/>);
    assert.match(button(on), /type="button" role="switch" aria-checked="true"/);
    assert.ok(on.includes('>Log pipeline times</p>'));
    assert.doesNotMatch(button(on), /disabled/);
    const off = renderToStaticMarkup(<ToggleComponent text="Log pipeline times" isToggled={false} disabled/>);
    assert.match(button(off), /aria-checked="false" disabled=""/);
});
