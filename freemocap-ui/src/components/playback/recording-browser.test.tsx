// The recording list never shows a value that the server does not know as a fact: while a processing task owns a
// recording, its row says "Processing" and shows no stage count and no camera count.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {Provider} from 'react-redux';

test('the row of a busy recording says "Processing" and shows no zeros', async () => {
    const {store} = await import('@/store');
    const {fetchAllRecordings} = await import('@/store/slices/recording-status/recording-status-thunks');
    const {RecordingBrowser} = await import('./RecordingBrowser');
    const entry = {created_timestamp: null, total_frames: null, duration_seconds: null, fps: null, status: null, layout_validation: null};
    const show = (recording: object): string => {
        store.dispatch({type: fetchAllRecordings.fulfilled.type, payload: {recordings: [{...entry, ...recording}], fetchedAt: 0}, meta: {}});
        return renderToStaticMarkup(<Provider store={store}><RecordingBrowser onRecordingLoaded={() => {}}/></Provider>);
    };
    const busy = show({name: 'take', path: '/r/take', video_count: null, total_size_bytes: null, status_summary: null});
    assert.match(busy, />Processing</);
    assert.doesNotMatch(busy, /\d+\/\d+ stages|\d+ cam|null/);
    const free = show({name: 'take', path: '/r/take', video_count: 2, total_size_bytes: 5,
        status_summary: {blender_export_ready: false, stages_complete: 1, stages_total: 4}});
    assert.match(free, /1\/4 stages/);
    assert.match(free, /2 cams/);
    assert.doesNotMatch(free, />Processing</);
});
