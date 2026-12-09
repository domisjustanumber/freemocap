import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import '@/store';
import {ServerContext, type ServerContextValue} from '@/services/server/server-context';
import {cameraLabel} from '@/store/slices/cameras/cameras-types';
import {CameraView} from './CameraView';

test('the camera line of the live view names the camera "Cam <index>"; the statistics line waits for an overlay (ADR-PKC9)', () => {
    assert.equal(cameraLabel(1), 'Cam 1');
    const server = {attachTile: () => () => {}, getFps: () => null, getServerFps: () => null, getOverlayStats: () => null} as unknown as ServerContextValue;
    const html = renderToStaticMarkup(<ServerContext.Provider value={server}><CameraView cameraIndex={2} cameraId="cam-a"/></ServerContext.Provider>);
    assert.ok(html.includes('>Cam 2 - cam-a</span>'), html);
    assert.ok(!html.includes('Camera 2') && !html.includes('#2'));
    assert.match(html, /<div hidden="" style="font-size:10px;white-space:nowrap"><\/div><div class="camera-stats flex" style="font-size:10px/,
        'the statistics line has the size of the camera line, above it, in the box of the view');
});
