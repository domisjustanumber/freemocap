import assert from 'node:assert/strict';
import {test} from 'node:test';
import {TileTimings} from '@skellycam/player';
import {shareTileTimings, TILE_TIMINGS_STALE_MS, tileTimingsShare, watchTileTimings} from './tile-timings-channel';

test('the tile timings are on only while a metrics window asks for them, and the summaries go out once per tick', () => {
    let now = 0;
    const timings = new TileTimings(() => now);
    timings.handle('cam0', null).add('ui_draw', 0.5);
    const share = tileTimingsShare(timings);
    assert.equal(share.tick(0), null, 'nobody asked: off, and nothing to send');
    assert.equal(timings.on, false);
    share.want(100);
    assert.equal(timings.on, true);
    now = 1000;
    const summaries = share.tick(1100)!;
    assert.deepEqual(summaries.map(summary => [summary.camera_id, summary.source, summary.clock]), [['cam0', 'ui', 'performance.now']]);
    assert.equal(summaries[0].steps.ui_draw.n, 1);
    assert.notEqual(share.tick(100 + TILE_TIMINGS_STALE_MS), null);
    // The metrics window closed: no request for longer than the stale time switches the timings off again.
    assert.equal(share.tick(101 + TILE_TIMINGS_STALE_MS), null);
    assert.equal(timings.on, false);
});

test('a metrics window gets the summaries of the main window over the channel, and null when they stop', async () => {
    const timings = new TileTimings();
    timings.handle('cam0', null);
    const received: unknown[] = [];
    const stopWatch = watchTileTimings(summaries => received.push(summaries), 20);
    const stopShare = shareTileTimings(timings, 20);
    try {
        const deadline = Date.now() + 2000;
        while (!received.some(Array.isArray) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
        const summaries = received.find(Array.isArray) as {camera_id: string}[];
        assert.deepEqual(summaries.map(summary => summary.camera_id), ['cam0']);
        assert.equal(timings.on, true);
    } finally {
        stopShare();
        stopWatch();
    }
    assert.equal(timings.on, false, 'a main window that stops sharing switches its timings off');
});
