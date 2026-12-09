// A 3D view change keeps the data provider and the tile grid at one place in the element tree (ADR-QCY3). The points
// do not need the 3D view: a 3D view change keeps the data, the run choice, the play state and the tiles.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {PlaybackMain} from '../../PlaybackMain';
import {RecordingPlaybackProvider} from '@/components/viewport3d/RecordingPlaybackProvider';

type Node = React.ReactNode;

/** The identity that React reconciles by, from the root to `match`: at each level the type, the key, and the slot
 *  in the children (an array index, or "only" for a single child: a change between the two mounts again). */
function pathTo(node: Node, match: (node: Node) => boolean, path: string[] = []): string[] | null {
    if (match(node)) return path;
    if (!React.isValidElement(node)) return null;
    const type = typeof node.type === 'string' ? node.type : (node.type as {displayName?: string; name?: string}).displayName ?? (node.type as {name?: string}).name;
    const here = [...path, `${type}#${node.key}`];
    const children = (node.props as {children?: Node}).children;
    if (!Array.isArray(children)) return pathTo(children, match, [...here, 'only']);
    for (const [index, child] of children.entries()) {
        const found = pathTo(child, match, [...here, String(index)]);
        if (found) return found;
    }
    return null;
}

const noop = (): void => {};
const grid = <i data-testid="grid"/>;
const viewport = <b data-testid="viewport"/>;
const layout = (show3dView: boolean) => PlaybackMain({
    show3dView, direction: 'horizontal', panelsKey: 'main-panels-0-horizontal', grid, viewport,
    provider: {recordingId: 'take', recordingParentDirectory: null, getRecordingTime: () => null, mediaAvailable: true,
        manifest: null, reloadManifest: noop, onPlaybackRun: noop, load: show3dView},
});

test('a 3D view change keeps the provider and the grid at the same place and key; only the 3D panel comes and goes', () => {
    const on = layout(true), off = layout(false);
    const isProvider = (node: Node) => React.isValidElement(node) && node.type === RecordingPlaybackProvider;
    const isGrid = (node: Node) => node === grid;
    const isViewport = (node: Node) => node === viewport;
    assert.deepEqual(pathTo(on, isProvider), []);
    assert.deepEqual(pathTo(off, isProvider), [], 'the provider is the root of both layouts');
    const gridPath = pathTo(on, isGrid);
    assert.ok(gridPath && gridPath.some(step => step.endsWith('PanelGroup)#main-panels-0-horizontal')), String(gridPath));
    assert.deepEqual(pathTo(off, isGrid), gridPath, 'the grid has the same path, types, keys and slots');
    assert.ok(pathTo(on, isViewport), 'the 3D panel holds the canvas with the 3D view on');
    assert.equal(pathTo(off, isViewport), null, 'no canvas with the 3D view off');
});
