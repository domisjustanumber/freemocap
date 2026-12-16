import {test, expect, type Page} from './fixtures/network-guard';
import {build} from 'esbuild';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';

async function mountPipeline(page: Page) {
    // Isolated page: every request is intercepted, including calibration and cameras.
    await page.route('**/*', route => route.fulfill({contentType: 'text/html', body: '<div id="root"></div>'}));
    await page.goto('https://realtime-startup.test/');
    const bundle = await build({preserveSymlinks: true, jsx: 'automatic', stdin: {contents: `
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import {Provider} from 'react-redux';
        import {store} from './src/store/store';
        import {applyRealtimePipeline, pipelineConfigUpdated} from './src/store/slices/realtime';
        import {loadRealtimeCalibrationDefault} from './src/store/slices/calibration/calibration-thunks';
        import {OperationErrorBanner} from './src/components/common/OperationErrorBanner';
        import CalibrationReferenceFrame from './src/components/pipeline-progress/calibration-progress/calibration-reference-frame';
        import {getDetailedErrorMessage} from './src/store/slices/thunk-helpers';
        const calibration = {path: 'selected-calibration.toml', metadata: {board: {
            squares_x: 7, squares_y: 5, square_length_mm: 42,
            marker_length_ratio: 0.8, aruco_dictionary_enum: 0,
        }}};
        store.dispatch(loadRealtimeCalibrationDefault.pending('test-calibration', undefined));
        store.dispatch(loadRealtimeCalibrationDefault.fulfilled(calibration, 'test-calibration', undefined));
        window.readConfig = () => store.getState().realtime.pipelineConfig;
        window.applyConfig = async (detector) => {
            const config = structuredClone(window.readConfig());
            config.camera_node_config.detector_type = detector;
            config.camera_node_config.rtmpose_confidence_threshold = 0.0065;
            // Reproduce a resolved server recipe retained by an already-open UI.
            config.camera_node_config.skeleton_tracker_config = {stages: [{
                bbox_smoothing: {alpha: 0.4}, children: [{
                    object_detector: {detector_type: 'keypoint_bbox', session_backend: 'cpu'},
                    bbox_smoothing: {alpha: 0.4},
                }],
            }]};
            config.camera_node_config.charuco_tracker_config = {stages: []};
            store.dispatch(pipelineConfigUpdated(config));
            window.updatedConfig = window.readConfig();
            return store.dispatch(applyRealtimePipeline(config));
        };
        window.formatError = (body, status, statusText) => getDetailedErrorMessage(new Response(body, {status, statusText}));
        createRoot(document.getElementById('root')).render(<Provider store={store}>
            <OperationErrorBanner /><CalibrationReferenceFrame calibrationPath={calibration.path} />
        </Provider>);
    `, loader: 'tsx', resolveDir: resolve('.')}, bundle: true, write: false,
        format: 'esm', outdir: 'realtime-test-bundle', loader: {'.yaml': 'text'}, alias: {'@': resolve('src')}});
    for (const file of bundle.outputFiles) {
        if (file.path.endsWith('.css')) await page.addStyleTag({content: file.text});
        else await page.addScriptTag({content: file.text, type: 'module'});
    }
    // The shared classes of the app (pre-wrap-anywhere and the like) come from the global sheet, not the bundle.
    await page.addStyleTag({path: resolve('node_modules/@skellycam/style/styles/components.css')});
}

test('Apply sends selected settings without replaying generated tracker recipes', async ({page}) => {
    test.setTimeout(60000);
    await mountPipeline(page);
    let request: any;
    await page.route('**/freemocap/realtime/apply', async route => {
        request = route.request().postDataJSON();
        // The server response contains derived configuration; it must not become editable settings.
        await route.fulfill({json: {camera_group_id: 'test-cameras', pipeline_id: 'test-pipeline',
            resolved_config: {...request.realtimeConfig, camera_node_config: {
                ...request.realtimeConfig.camera_node_config,
                skeleton_tracker_config: {stages: []}, charuco_tracker_config: {stages: []},
            }}}});
    });
    const bodies: [string, unknown][] = [];
    for (const detector of ['mediapipe', 'rtmpose']) {
        const result = await page.evaluate(detector => (window as any).applyConfig(detector), detector);
        expect(result.type).toBe('realtime/apply/fulfilled');
        const settings = request.realtimeConfig.camera_node_config;
        expect(settings).not.toHaveProperty('skeleton_tracker_config');
        expect(settings).not.toHaveProperty('charuco_tracker_config');
        expect(settings.detector_type).toBe(detector);
        expect(settings.rtmpose_confidence_threshold).toBe(0.0065);
        expect(settings.charuco_board.square_length_mm).toBe(42);
        expect(request.realtimeConfig.aggregator_config.calibration_toml_path).toBe('selected-calibration.toml');
        const restored = await page.evaluate(() => (window as any).readConfig().camera_node_config);
        expect(restored).not.toHaveProperty('skeleton_tracker_config');
        expect(restored).not.toHaveProperty('charuco_tracker_config');
        const updated = await page.evaluate(() => (window as any).updatedConfig.camera_node_config);
        expect(updated).not.toHaveProperty('skeleton_tracker_config');
        expect(updated).not.toHaveProperty('charuco_tracker_config');
        bodies.push([detector, request]);
    }
    // Validate the actual browser-generated bodies using the backend's request model, in one Python process: its
    // import is most of the time. This imports configuration only; no app, camera or inference worker is started.
    const python = process.env.FREEMOCAP_PYTHON ?? resolve(process.platform === 'win32'
        ? '../.venv/Scripts/python.exe' : '../.venv/bin/python');
    execFileSync(python, ['-B', '-c', `
import json,sys
from freemocap.api.http.realtime.realtime_router import RealtimePipelineConnectRequest
for detector, body in json.load(sys.stdin):
    request = RealtimePipelineConnectRequest.model_validate(body)
    camera = request.realtime_config.camera_node_config
    assert camera.charuco_board.square_length_mm == 42
    assert camera.rtmpose_confidence_threshold == 0.0065
    # Tracker owns the detector recipe; Core keeps only the selected detector.
    assert camera.detector_type == detector
`], {cwd: resolve('..'), input: JSON.stringify(bodies), timeout: 20000});
});

test('validation failures show field paths and messages in the actual error banner', async ({page}) => {
    await mountPipeline(page);
    await page.route('**/freemocap/realtime/apply', route => route.fulfill({status: 422, json: {detail: [
        {type: 'missing', loc: ['body', 'realtimeConfig', 'camera_node_config', 'skeleton_tracker_config', 'stages', 0, 'children', 0, 'object_detector', 'center_keypoint_names'], msg: 'Field required'},
        {type: 'extra_forbidden', loc: ['body', 'realtimeConfig', 'camera_node_config', 'skeleton_tracker_config', 'stages', 0, 'bbox_smoothing', 'alpha'], msg: 'Extra inputs are not permitted'},
    ]}}));
    await page.evaluate(() => (window as any).applyConfig('mediapipe'));
    const banner = page.locator('.operation-error-banner');
    await expect(banner).not.toContainText('HTTP');
    await expect(banner).toContainText('center_keypoint_names: Field required');
    await expect(banner).toContainText('bbox_smoothing.alpha: Extra inputs are not permitted');
    await expect(banner).not.toContainText('[object Object]');
    const calibrationError = page.locator('[aria-label="Streaming calibration reference frame"]').getByRole('alert');
    await expect(calibrationError).toContainText('center_keypoint_names: Field required');
    await expect(calibrationError).not.toContainText('[object Object]');
    await expect(calibrationError).toHaveCSS('white-space', 'pre-wrap');
    for (const [body, expected] of [
        // The server gave a readable text: only its words. Without one, the status stays.
        ['{"detail":"Calibration file is missing"}', 'Calibration file is missing'],
        ['{"detail":{"code":"recording_busy","owner":{}}}', 'The recording is in use by a run.'],
        ['{"error":{"message":"Camera connection failed"}}', 'Camera connection failed'],
        ['{"detail":{"reason":"Unexpected"}}', 'HTTP 500: Internal Server Error\n{"reason":"Unexpected"}'],
        ['{"detail":"Internal Server Error"}', 'HTTP 500: Internal Server Error'],
        ['Server unavailable', 'HTTP 500: Internal Server Error\nServer unavailable'],
        ['', 'HTTP 500: Internal Server Error'],
    ]) {
        const message = await page.evaluate(body =>
            (window as any).formatError(body, 500, 'Internal Server Error'), body);
        expect(message).toBe(expected);
    }
});
