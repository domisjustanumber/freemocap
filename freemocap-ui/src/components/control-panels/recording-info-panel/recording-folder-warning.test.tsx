// The recording folder picker (`RecordingPathTreeItem.tsx`) warns when the recording folder is itself a recording:
// - The check runs for a picked folder and for the saved folder at start (`freemocap:recording.directory`).
// - The sign of a recording is the one of `validateMocapDirectory`: video files in the folder or in its
//   `synchronized_videos`. `isTakeFolder` of the player cannot do the check, because the take bridge refuses a saved
//   folder that was not picked in this run.
// - The warning is next to the path. It names the parent folder and has a "Use the parent folder" button that sets
//   the recording folder to the parent. It does not block a recording.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {RecordingFolderWarning, parentFolder, parentIfRecording} from './RecordingPathTreeItem';

test('the parent folder keeps its separators and the drive root', () => {
    assert.equal(parentFolder('D:\\mocap\\recordings\\take_1'), 'D:\\mocap\\recordings');
    assert.equal(parentFolder('/data/recordings/take_1/'), '/data/recordings');
    assert.equal(parentFolder('C:\\take_1'), 'C:\\');
    assert.equal(parentFolder('/take_1'), null);
    assert.equal(parentFolder('take_1'), null);
});

test('only a folder that holds videos gets the parent as the suggestion', async () => {
    const asked: string[] = [];
    const validate = (hasVideos: boolean) => async (folder: string) => {asked.push(folder); return {hasVideos};};
    assert.equal(await parentIfRecording('/data/recordings/take_1', validate(true)), '/data/recordings');
    assert.equal(await parentIfRecording('/data/recordings', validate(false)), null);
    assert.equal(await parentIfRecording('', validate(true)), null, 'no folder: no check');
    assert.deepEqual(asked, ['/data/recordings/take_1', '/data/recordings']);
});

test('the warning names the parent folder and offers the one-click change', () => {
    const html = renderToStaticMarkup(<RecordingFolderWarning parent="/data/recordings" onUseParent={() => {}}/>);
    assert.match(html, /role="alert"/);
    assert.ok(html.includes('This folder is itself a recording, so new recordings go inside it. Use its parent folder: /data/recordings'), html);
    assert.match(html, /<button[^>]*>(?:<[^>]+>)*Use the parent folder(?:<\/[^>]+>)*<\/button>/);
    assert.ok(!html.includes('disabled'), 'it does not block');
});
