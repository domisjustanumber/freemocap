import {test, expect} from './fixtures/network-guard';
import {build} from 'esbuild';
import path from 'node:path';

// The board warnings of a calibration recording and the left-out cameras of a calibration (ADR-GKX4), with fake cameras.
test('the calibration panel warns for each camera that has not seen the board and names the left-out cameras', async ({page}, testInfo) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({width: 900, height: 600});
    await page.route('http://localhost:53117/', route => route.fulfill({contentType: 'text/html', body: '<html></html>'}));
    await page.route('http://localhost:53117/freemocap/realtime/apply', route => route.fulfill({json: {camera_group_id: 'g', pipeline_id: 'p',
        resolved_config: route.request().postDataJSON().realtimeConfig}}));  // the charuco switch sends the config
    await page.goto('http://localhost:53117/');
    await page.setContent('<main id="root" style="max-width:520px;margin:40px auto"></main>');

    const bundle = await build({preserveSymlinks: true, jsx: 'automatic',
        stdin: {resolveDir: path.resolve('.'), loader: 'tsx', contents: `
            import './src/styles/App.css';
            import React from 'react';
            import {createRoot} from 'react-dom/client';
            import {Provider} from 'react-redux';
            import {MemoryRouter} from 'react-router-dom';
            import {createDefaultCameraConfig, detectCameras} from '@skellycam/cameras';
            import {store} from './src/store/store';
            import {calibrationLoadedFromBundle} from './src/store/slices/calibration';
            import {serverStateReceived} from './src/store/slices/connection/connection-slice';
            import {pipelineConfigUpdated} from './src/store/slices/realtime/realtime-slice';
            import {camerasReceived} from './src/store/slices/camera-layout';
            import CalibrationModule from './src/components/pipeline-progress/calibration-progress/calibration-module';
            const w = window as any;
            w.__seen = [];
            const cams = [['aaa', 0, 'C930e'], ['bbb', 1, 'c922'], ['ccc', 2, 'Kiyo Pro']].map(([id, index, name]) => {
                const config = createDefaultCameraConfig(id as string, index as number, name as string);
                return {id, index, name, actualConfig: config, desiredConfig: config, connectionStatus: 'connected', selected: true, inGroup: true, deviceInfo: {}};
            });
            store.dispatch(detectCameras.fulfilled(cams as any, 'fake'));
            store.dispatch(serverStateReceived({server_pid: 1, state: {camera_groups: {},
                realtime_pipelines: [{id: 'p', camera_group_id: 'g', camera_ids: ['aaa', 'bbb'], alive: true}]}} as any));
            w.setCharuco = (on: boolean) => store.dispatch(pipelineConfigUpdated({...store.getState().realtime.pipelineConfig,
                camera_node_config: {...store.getState().realtime.pipelineConfig.camera_node_config, charuco_tracking_enabled: on}}));
            w.loadLeftOut = () => store.dispatch(calibrationLoadedFromBundle({path: 'C:/recordings/take/take_camera_calibration.toml',
                cameras: [{}, {}], metadata: {aligned: false, left_out_cameras: {'ccc': '0 of 40 observation frames have at least 7 detected Charuco corners (0 frames contain corners; maximum corners in a frame: 0)'}}} as any));
            w.setMatches = (kinds: string[]) => store.dispatch(camerasReceived(['aaa', 'bbb', 'ccc'].map((id, index) =>
                ({id, match_kind: kinds[index]})) as any));
            w.loadPlain = () => store.dispatch(calibrationLoadedFromBundle({path: 'C:/recordings/take/take_camera_calibration.toml',
                cameras: [{}, {}], metadata: {aligned: false}} as any));
            const tilted = (degrees: number) => { const a = degrees * Math.PI / 180;
                return [[1, 0, 0], [0, -Math.sin(a), Math.cos(a)], [0, -Math.cos(a), -Math.sin(a)]]; };
            w.loadTilted = () => store.dispatch(calibrationLoadedFromBundle({path: 'C:/recordings/take/take_camera_calibration.toml',
                cameras: [{world_orientation: tilted(77)}, {world_orientation: tilted(50)}],
                metadata: {aligned: true, alignment_result: {method: 'charuco'}}} as any));
            const root = createRoot(document.getElementById('root')!);
            let mount = 0;
            w.renderPanel = (recording: boolean) => { w.__recording = recording; mount += 1;
                root.render(<Provider store={store}><MemoryRouter><CalibrationModule key={mount}/></MemoryRouter></Provider>); };
        `},
        external: ['/images/*', '../images/*', '../assets/icons/import-icon.svg'],
        bundle: true, write: false, outdir: 'calibration-warnings-test', format: 'esm',
        alias: {'@': path.resolve('src')}, loader: {'.yaml': 'text', '.webp': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl'},
        plugins: [{name: 'external-boundaries', setup(builder) {
            builder.onResolve({filter: /^@\/services$/}, () => ({path: 'services', namespace: 'mock'}));
            builder.onResolve({filter: /useCalibration$/}, () => ({path: 'calibration', namespace: 'mock'}));
            builder.onResolve({filter: /ImportVideosModal$/}, () => ({path: 'import', namespace: 'mock'}));
            builder.onLoad({filter: /.*/, namespace: 'mock'}, args => ({loader: 'ts', resolveDir: path.resolve('.'), contents:
                args.path === 'services' ? `export const useElectronIPC=()=>({api:null,isElectron:false});
                    export const useServer=()=>({connectedCameraIds:['aaa','bbb','ccc'],isConnected:true,isFailed:false,
                        getBoardSeenAt:(id: string)=>(window as any).__seen.includes(id)?Date.now():null});
                    export const serverUrls={};` :
                args.path === 'import' ? 'export default function ImportModal(){return null;}' :
                `import {useAppSelector} from '@/store'; export const useCalibration=()=>({config:useAppSelector(state=>state.calibration.config),
                    isLoading:false,isRecording:(window as any).__recording,updateCalibrationConfig:()=>{},recordingProgress:0,clearError:()=>{},setManualRecordingPath:()=>{},dispatchStartCalibrationRecording:()=>{},dispatchStopCalibrationRecording:()=>{},calibrateSelectedRecording:()=>{}});`
            }));
        }}],
    });
    for (const file of bundle.outputFiles) {
        if (file.path.endsWith('.css')) await page.addStyleTag({content: file.text});
        else await page.addScriptTag({content: file.text, type: 'module'});
    }
    const notSeen = (label: string) => page.getByText(`${label} has not seen the board yet.`, {exact: true});
    const notChecked = (label: string) => page.getByText(`${label} is not checked for the board: real-time charuco detection does not run for it.`, {exact: true});

    // Not seen: aaa and bbb have live detection and no board yet; ccc has no realtime pipeline, so it is not checked.
    await page.evaluate(() => (window as any).renderPanel(true));
    await expect(notSeen('Cam 0 · C930e')).toBeVisible();
    await expect(notSeen('Cam 1 · c922')).toBeVisible();
    await expect(notChecked('Cam 2 · Kiyo Pro')).toBeVisible();
    await expect(notSeen('Cam 2 · Kiyo Pro')).toHaveCount(0);
    await page.screenshot({path: testInfo.outputPath('calibration-board-not-seen.png')});

    // Seen: the warning of a camera goes when it sees the board (the panel renders each second while it records).
    await page.evaluate(() => (window as any).__seen.push('aaa'));
    await expect(notSeen('Cam 0 · C930e')).toHaveCount(0);
    await expect(notSeen('Cam 1 · c922')).toBeVisible();
    await page.screenshot({path: testInfo.outputPath('calibration-board-seen.png')});

    // Not checked: with real-time charuco detection off, no camera is checked.
    await page.evaluate(() => (window as any).setCharuco(false));
    await expect(notChecked('Cam 0 · C930e')).toBeVisible();
    await expect(notChecked('Cam 1 · c922')).toBeVisible();
    await expect(notSeen('Cam 1 · c922')).toHaveCount(0);
    await page.screenshot({path: testInfo.outputPath('calibration-board-not-checked.png')});

    // The calibrated panel names the left-out camera and its reason; it shows no board warning.
    await page.evaluate(() => { (window as any).loadLeftOut(); (window as any).renderPanel(false); });
    await expect(page.getByText('Camera ccc is not in this calibration: 0 of 40 observation frames have at least 7 detected Charuco corners (0 frames contain corners; maximum corners in a frame: 0).', {exact: true})).toBeVisible();
    await expect(page.getByText(/not seen the board|not checked for the board/)).toHaveCount(0);
    await page.screenshot({path: testInfo.outputPath('calibration-left-out.png')});

    // While real-time processing runs (an alive pipeline), a live camera that the calibration does not describe.
    const ignoredText = 'Cam 2 · Kiyo Pro is not in this calibration: 3D ignores it and shows it in 2D only.';
    await page.evaluate(() => (window as any).setMatches(['exact', 'exact', 'unmatched']));
    await expect(page.getByText(ignoredText, {exact: true})).toHaveCount(0);  // the left-out text names it with its reason
    await page.evaluate(() => (window as any).loadPlain());
    await expect(page.getByText(ignoredText, {exact: true})).toBeVisible();
    await page.screenshot({path: testInfo.outputPath('calibration-ignored-camera.png')});
    await page.evaluate(() => (window as any).setMatches(['exact', 'unmatched', 'unmatched']));
    await expect(page.getByText('3D is off: it needs at least two cameras of this calibration.', {exact: true})).toBeVisible();
    await expect(page.getByText(ignoredText, {exact: true})).toHaveCount(0);

    // A ChArUco ground plane from a board that was not lying flat: the image-up direction is 63 degrees from world +Z.
    await page.evaluate(() => (window as any).setMatches(['exact', 'exact', 'exact']));
    await page.evaluate(() => (window as any).loadTilted());
    await expect(page.getByText('Calibration board was not lying flat, so the 3D view will be tilted. Lay it flat and record again if you want to correct this.', {exact: true})).toBeVisible();
    await page.screenshot({path: testInfo.outputPath('calibration-board-tilted.png')});
    expect(errors).toEqual([]);
});
