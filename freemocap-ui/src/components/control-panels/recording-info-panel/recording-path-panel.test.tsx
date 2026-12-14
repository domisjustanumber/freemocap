import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {Provider} from 'react-redux';
import {store} from '@/store';
import {recordingDirectoryChanged} from '@/store/slices/recording/recording-slice';
import {RecordingPathPanel} from './RecordingPathPanel';

test('the folder line shows a Windows path with one kind of separator', () => {
    store.dispatch(recordingDirectoryChanged('C:\\data\\recordings'));
    const html = renderToStaticMarkup(<Provider store={store}><RecordingPathPanel/></Provider>);
    assert.match(html, />C:\\data\\recordings\\[^<\\/]+</);
});
