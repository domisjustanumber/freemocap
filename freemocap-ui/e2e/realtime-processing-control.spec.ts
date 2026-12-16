import {test, expect} from './fixtures/network-guard';
import {build} from 'esbuild';
import {resolve} from 'node:path';
import {appUrl} from './fixtures/app-server';

test('processing control remains usable after failure, a refused start, a camera change, edited settings, reconnect and late responses', async ({page}) => {
    test.setTimeout(60000);
    page.on('pageerror', error => {throw error;});
    const requests: any[] = [];
    let release: (() => Promise<void>) | undefined;
    await page.route('**/*', async route => {
        if (route.request().method() === 'OPTIONS') return route.fulfill({status:204,
            headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'*'}});
        if (!route.request().url().includes('/freemocap/realtime/apply')) {
            return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});
        }
        const body = route.request().postDataJSON();
        requests.push(body);
        const reply = (status: number, value: unknown) => route.fulfill({status,
            headers:{'Access-Control-Allow-Origin':'*'}, json:value});
        if (requests.length === 1) return reply(409, {detail:{code:'no-camera-group',message:'Camera unavailable'}});
        if (requests.length === 3) {
            release = () => reply(500, {detail:{message:'Failure from old server'}});
            return;
        }
        return reply(200,{pipeline_id:'pipeline',camera_group_id:'group',resolved_config:body.realtimeConfig});
    });
    await page.goto('https://realtime-control.test/');
    const bundle = await build({preserveSymlinks: true, jsx: 'automatic', stdin:{contents:`
        import React from 'react'; import {createRoot} from 'react-dom/client'; import {Provider} from 'react-redux';
        import {store} from './src/store/store';
        import {RealtimeProcessingButton} from './src/components/control-panels/realtime-panel/RealtimeProcessingButton';
        import {OperationErrorBanner} from './src/components/common/OperationErrorBanner';
        import {OperationNotices} from './src/components/common/OperationNotices';
        import {useRealtimePipelineSync} from './src/hooks/useRealtimePipelineSync';
        import {pipelineConfigUpdated} from './src/store/slices/realtime/realtime-slice';
        import {serverDisconnected,wsConnectionChanged,serverStateReceived} from './src/store/slices/connection/connection-slice';
        import {taskSnapshotReceived} from './src/store/slices/pipelines/pipelines-slice';
        import {calibrationLoadedFromBundle} from './src/store/slices/calibration';
        import {calibrationFixture} from './e2e/fixtures/calibration';
        // A loaded calibration lets each apply skip the calibration request, which this page does not answer.
        store.dispatch(calibrationLoadedFromBundle(calibrationFixture('C:/calibration.toml')));
        let pid=1, revision=0;
        // stop_cause 'cameras_changed': a camera change stopped the pipeline, which is not a failure (ADR-C1H1)
        window.observe = (alive, error, stop_cause = null) => store.dispatch(serverStateReceived({server_pid:pid,state:{camera_groups:{},
            realtime_pipelines:alive||error?[{id:'pipeline',camera_group_id:'group',camera_ids:[],alive,error,stop_cause}]:[]}}));
        // The server's start task (ADR-M6VA): queued or running, complete when the first processed frame arrived, failed.
        // A refused start is a failed task with no pipeline (ADR-G19V).
        window.task = (n, status, pipeline = 'pipeline') => store.dispatch(taskSnapshotReceived({server_instance_id:'00000000-0000-4000-8000-00000000000'+pid,
            revision:++revision,recording_owners:[],tasks:[{task_id:'realtime_startup:'+n,revision:1,task_type:'realtime_startup',
            recording:null,status,progress:{phase:'starting',progress_fraction:null,detail:'starting'},cameras:[],
            created_at:'2026-12-08T10:00:0'+n+'Z',updated_at:'2026-12-08T10:00:0'+n+'Z',result:{status,pipeline_id:pipeline}}]}));
        window.reconnect = () => {store.dispatch(serverDisconnected());pid++;store.dispatch(wsConnectionChanged(true));window.observe(false);};
        window.edit = enabled => {const config=structuredClone(store.getState().realtime.pipelineConfig);
            config.camera_node_config.skeleton_tracking_enabled=enabled;store.dispatch(pipelineConfigUpdated(config));};
        window.reconnect();window.edit(false);
        function App(){const state=useRealtimePipelineSync();return <><OperationNotices/><OperationErrorBanner/>
            <RealtimeProcessingButton connected={state.isConnected} loading={state.isLoading} onToggle={state.toggleConnection}/></>}
        createRoot(document.getElementById('root')).render(<Provider store={store}><App/></Provider>);
    `,resolveDir:resolve('.'),loader:'tsx'},bundle:true,write:false,format:'esm',
        alias:{'@':resolve('src')},loader:{'.css': 'empty', '.yaml':'text'},define:{'import.meta.env':'{}'}});
    await page.addScriptTag({content:bundle.outputFiles[0].text,type:'module'});
    const button = page.getByRole('button',{name:'Real-time processing',exact:true});
    const icon = button.locator('span.icon');
    await expect(button).toHaveAccessibleDescription('Off');
    await button.click();
    await expect(page.getByRole('alert')).toContainText('Camera unavailable');
    await expect(page.getByRole('alert')).not.toContainText('[object Object]');
    await expect(button).toHaveText('Real-time processing');
    await expect(button).toBeEnabled();
    // a failed HTTP request is not an observation of the server: no red
    await expect(button).toHaveAccessibleDescription('Off');
    // the server reports the refusal as its failed start task: red, the same label, enabled (owner, Q171)
    await page.evaluate(() => (window as any).task(1, 'failed', null));
    await expect(button).toHaveAccessibleDescription('Failed');
    await expect(icon).toHaveClass(/stop-alert-icon/);
    await expect(button).toHaveText('Real-time processing');
    await expect(button).toBeEnabled();
    // a server restart ends it with fresh messages, no refresh
    await page.evaluate(() => (window as any).reconnect());
    await expect(button).toHaveAccessibleDescription('Off');
    await expect(button).toBeEnabled();
    await page.evaluate(() => (window as any).edit(true));
    await button.click();
    await expect.poll(() => requests.length).toBe(2);
    expect(requests[1].realtimeConfig.camera_node_config.skeleton_tracking_enabled).toBe(true);
    await expect(button).toHaveAttribute('aria-pressed','true');
    await expect(page.getByRole('alert')).toHaveCount(0);
    // the server starts: the icon turns, and an alive pipeline is not yet green
    await page.evaluate(() => {(window as any).task(2,'running'); (window as any).observe(true);});
    await expect(button).toHaveAccessibleDescription('Starting');
    await expect(icon).toHaveClass(/loader-icon/);
    await expect(button).not.toHaveClass(/activated/);
    await page.evaluate(() => (window as any).task(2,'complete'));
    await expect(button).toHaveAccessibleDescription('Running');
    await expect(button).toHaveClass(/activated/);
    await expect(icon).toHaveClass(/live-active-icon/);
    // the pipeline fails: red, the same label, enabled, and the next click sends a new request
    await page.evaluate(() => (window as any).observe(false, 'Model files not on this system.'));
    await expect(button).toHaveAttribute('aria-pressed','false');
    await expect(button).toHaveAccessibleDescription('Failed');
    await expect(icon).toHaveClass(/stop-alert-icon/);
    await expect(button).not.toHaveClass(/activated/);
    await expect(button).toHaveText('Real-time processing');
    await expect(button).toBeEnabled();
    await button.click();
    await expect.poll(() => requests.length).toBe(3);
    await expect(button).toBeEnabled();
    await expect(button).toHaveAccessibleDescription('Waiting for the server');
    await page.evaluate(() => (window as any).task(3,'running'));
    await expect(button).toHaveAccessibleDescription('Starting');
    // the server restarts during the start: fresh messages of the new server, no refresh
    await page.evaluate(() => (window as any).reconnect());
    await expect(button).toHaveAttribute('aria-busy','false');
    await expect(button).toHaveAccessibleDescription('Off');
    await release!();
    await page.waitForTimeout(100);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(button).toBeEnabled();
    await expect(button).toHaveAccessibleDescription('Off');
    await button.click();
    await expect.poll(() => requests.length).toBe(4);
    await expect(button).toHaveAttribute('aria-pressed','true');
    await expect(button).toHaveText('Real-time processing');
    // a camera change stops the running pipeline: a neutral state, the same label, enabled (owner, Q236)
    await page.evaluate(() => {(window as any).task(4,'complete'); (window as any).observe(true);});
    await expect(button).toHaveAccessibleDescription('Running');
    const stopped = 'Real-time processing stopped because a camera was opened or closed. Start real-time processing again.';
    await page.evaluate(text => (window as any).observe(false, text, 'cameras_changed'), stopped);
    await expect(button).toHaveAccessibleDescription('Stopped: the cameras changed');
    // the cause shows as a neutral line, and a planned stop is no error (owner, Q332)
    const notice = page.getByRole('status');
    await expect(notice).toHaveText('Stopped: the cameras changed');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(icon).toHaveClass(/(^| )live-icon( |$)/);  // the idle icon, not a stop icon (ADR-P2FR)
    await expect(button).not.toHaveClass(/activated/);
    await expect(button).toHaveAttribute('aria-pressed','false');
    await expect(button).toHaveText('Real-time processing');
    await expect(button).toBeEnabled();
    // the next click starts again with the current settings
    await page.evaluate(() => (window as any).edit(false));
    await button.click();
    await expect.poll(() => requests.length).toBe(5);
    expect(requests[4].realtimeConfig.camera_node_config.skeleton_tracking_enabled).toBe(false);
    await page.evaluate(() => (window as any).task(5,'running'));
    await expect(button).toHaveAccessibleDescription('Starting');
    await expect(notice).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-pressed','true'); // the answer of the request is in
    // a real failure stays red
    await page.evaluate(() => {(window as any).task(5,'failed'); (window as any).observe(false, 'RealtimeCameraNode-1625 exited with code 1');});
    await expect(button).toHaveAccessibleDescription('Failed');
    await expect(icon).toHaveClass(/stop-alert-icon/);
    await expect(page.getByRole('alert')).toContainText('RealtimeCameraNode-1625 exited with code 1');
    await expect(notice).toHaveCount(0);
    // a refused start stays red, also beside a pipeline that a camera change stopped
    await page.evaluate(text => {(window as any).task(6,'failed',null); (window as any).observe(false, text, 'cameras_changed');}, stopped);
    await expect(button).toHaveAccessibleDescription('Failed');
    await expect(icon).toHaveClass(/stop-alert-icon/);
    // the stopped state ends with the server: a restart gives Off
    await page.evaluate(text => {(window as any).task(6,'complete'); (window as any).observe(false, text, 'cameras_changed');}, stopped);
    await expect(button).toHaveAccessibleDescription('Stopped: the cameras changed');
    await expect(notice).toHaveText('Stopped: the cameras changed');
    await page.evaluate(() => (window as any).reconnect());
    await expect(notice).toHaveCount(0);
    await expect(button).toHaveAccessibleDescription('Off');
    await expect(icon).toHaveClass(/live-icon/);
    await expect(button).toBeEnabled();
});

test('an error banner never covers the processing control in the app layout', async ({page}) => {
    test.setTimeout(120000);
    // The whole app from source (fixtures/app-server.ts); no server answers.
    await page.route(/:53117\//, route => route.abort());
    await page.routeWebSocket(/:53117\//, socket => socket.close());
    await page.setViewportSize({width: 1600, height: 900});
    await page.addInitScript(() => sessionStorage.setItem('freemocap.welcomeShown', 'true'));
    await page.goto(await appUrl());
    const button = page.getByRole('button', {name: 'Real-time processing', exact: true});
    await expect(button).toBeVisible({timeout: 60000});
    const banner = page.locator('.operation-error-banner');
    const pageBox = () => page.locator('.right-side-panel .flex-1.min-h-0 > .flex-1.min-h-0').first().boundingBox();
    const before = await pageBox();
    for (const message of [
        'Model files not on this system. Download the model files, then start real-time processing again.',
        'RealtimeCameraNode-1625 exited with code 1',
    ]) {
        await page.evaluate(async text => {
            const {store} = await import('/src/store/store.ts');
            const {pipelineErrorReceived} = await import('/src/store/slices/realtime/realtime-slice.ts');
            store.dispatch(pipelineErrorReceived(text));
        }, message);
        await expect(banner).toContainText(message);
        // A trial click fails when another element (the banner) would receive the pointer events.
        await button.click({trial: true, timeout: 3000});
    }
    // Two messages stand one above the other over the bottom of the page, and the page does not move.
    await page.evaluate(async () => {
        const {store} = await import('/src/store/store.ts');
        const {serverStateReceived} = await import('/src/store/slices/connection/connection-slice.ts');
        store.dispatch(serverStateReceived({server_pid: 1, state: {camera_groups: {}, realtime_pipelines: [
            {id: 'p', camera_group_id: 'g', camera_ids: [], alive: false, error: 'x', stop_cause: 'cameras_changed'}]}} as never));
    });
    const notice = page.getByRole('status').filter({hasText: 'Stopped: the cameras changed'});
    await expect(notice).toBeVisible();
    const [top, bottom] = [(await notice.boundingBox())!, (await banner.boundingBox())!];
    expect(top.y + top.height).toBeLessThanOrEqual(bottom.y);
    expect(before).not.toBeNull();
    expect(await pageBox()).toEqual(before);
    await page.screenshot({path: test.info().outputPath('message-stack.png')});
    await banner.getByTitle('Dismiss').click();
    await expect(banner).toHaveCount(0);
});
