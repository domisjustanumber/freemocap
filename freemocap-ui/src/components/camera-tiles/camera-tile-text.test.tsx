// The texts of a live camera tile, in the bottomLeft slot of the tile of @skellycam/cameras (ADR-RS8B, ADR-PKC9):
// - The box of the slot, at the bottom left of the tile, outside the image, holds the statistics on a line above the
//   camera line: "N keypoints · frame N" (`overlayStatsText`). It has no landmark count (ADR-H19E). The font and the
//   size are those of the camera line (10 px, `--font-mono`). The line shows while the tile draws an observation. It
//   updates with the rates, one time each second, with no React render.
// - The charuco line is above the statistics line, in the same box, font and size. It shows while the tile draws a
//   block of the charuco detector, and it updates with the statistics (ADR-6GRW).
// - The camera line of the live tile has the label of the camera list, "Cam <index> · <name>" (`shortCameraLabel` of the
//   package). A long name ends with an ellipsis in the tile; its title holds the whole label.
// - The camera line shows only a rate of its own camera: "D:", the images that its tile drew per second. The rate of the
//   camera group is in the camera performance panel, and no tile shows it as a rate of its camera.
// - The tile of a take shows the label of the player ("Camera <index> · <name>"). The playback of a take shows no
//   statistics.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {Provider} from 'react-redux';
import {configureStore} from '@reduxjs/toolkit';
import {ServerContext, type ServerContextValue} from '@/services/server/server-context';
import {CameraTileText} from './CameraTileText';

test('the camera line of a live tile is "Cam <index> · <name>"; the charuco and statistics lines wait above it (ADR-PKC9, ADR-6GRW)', () => {
    const store = configureStore({reducer: {cameras: () => ({cameras: [{id: 'cam-a', index: 2, name: 'Test camera'}]})}});
    const server = {getFps: () => null, getOverlayStats: () => null, getCharucoStats: () => null} as unknown as ServerContextValue;
    const html = renderToStaticMarkup(<Provider store={store}><ServerContext.Provider value={server}>
        <CameraTileText cameraId="cam-a"/></ServerContext.Provider></Provider>);
    assert.ok(html.includes('title="Cam 2 · Test camera">Cam 2 · Test camera</span>'), html);
    assert.ok(!html.includes('Camera 2') && !html.includes('#2'));
    assert.ok(html.includes('D:<span') && !html.includes('S:<span') && !/camera-group/i.test(html), 'no rate of the camera group on a tile');
    assert.match(html, /<div hidden="" class="camera-view-stats-line"><\/div><div hidden="" class="camera-view-stats-line"><\/div><div class="camera-stats camera-view-stats-line /,
        'the charuco line, then the statistics line, have the size of the camera line, above it, in the box of the slot (ADR-6GRW)');
});
