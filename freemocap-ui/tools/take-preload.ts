// The preload of e2e/take-playback.spec.ts: the same take bridge as electron/preload/index.ts.
import {contextBridge, ipcRenderer} from 'electron';
import {exposeTakeBridge} from '../src/player/main/bridge.ts';

exposeTakeBridge(contextBridge, ipcRenderer);
