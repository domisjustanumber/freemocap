import {test, expect} from './fixtures/network-guard';
import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import path from 'node:path';

test('characterize UI defaults at the backend config boundary', async ({page}, info) => {
    const requests: any[] = [];
    await page.route('http://localhost:53117/**', async route => {
        if (route.request().method() === 'POST') {
            requests.push(route.request().postDataJSON());
            await route.fulfill({json: {success:true, task_id:'diagnostic'}});
        } else await route.fulfill({json: {server_instance_id:'11111111-1111-4111-8111-111111111111',revision:0,recording_owners:[],tasks:[]}});
    });
    await page.route('http://localhost:53117/', route => route.fulfill({contentType:'text/html',body:'<output id="result"></output>'}));
    await page.goto('http://localhost:53117/');
    const bundle = await build({preserveSymlinks: true, jsx: 'automatic', stdin:{resolveDir:path.resolve('.'),loader:'ts',contents:`
        import {store} from './src/store/store';
        import {activeRecordingSet} from './src/store/slices/active-recording/active-recording-slice';
        import {processMocapRecording} from './src/store/slices/mocap/mocap-thunks';
        async function run() {
            store.dispatch(activeRecordingSet({baseDirectory:'/recordings',recordingName:'baseline',origin:'browsed'}));
            await store.dispatch(processMocapRecording()).unwrap();
            document.getElementById('result')!.textContent='done';
        }
        void run().catch(error => {document.getElementById('result')!.textContent=String(error)});
    `},bundle:true,write:false,outdir:'contract-test',format:'esm',loader:{'.yaml':'text'},alias:{'@':path.resolve('src')}});
    for (const file of bundle.outputFiles) {
        if (file.path.endsWith('.css')) await page.addStyleTag({content:file.text});
        else await page.addScriptTag({content:file.text,type:'module'});
    }
    await expect(page.locator('#result')).toHaveText('done');
    expect(requests).toHaveLength(1);
    const python = process.env.FREEMOCAP_TEST_PYTHON ?? path.resolve(process.platform === 'win32' ? '../.venv/Scripts/python.exe' : '../.venv/bin/python');
    const output = execFileSync(python, ['-B','-c', `
import json, sys
from freemocap.core.tasks.mocap.mocap_task_config import PosthocMocapPipelineConfig
requests=json.load(sys.stdin)
result={'backend_default': PosthocMocapPipelineConfig().rtmpose_confidence_threshold}
result['ui_effective']=PosthocMocapPipelineConfig.model_validate(requests[0]['config']).rtmpose_confidence_threshold
print(json.dumps(result))
`], {cwd:path.resolve('..'),input:JSON.stringify(requests),encoding:'utf8'});
    const result=JSON.parse(output.trim().split('\n').at(-1)!);
    await info.attach('actual-ui-requests',{body:JSON.stringify(requests,null,2),contentType:'application/json'});
    await info.attach('backend-validation',{body:JSON.stringify(result,null,2),contentType:'application/json'});
    expect(result.ui_effective).toBe(result.backend_default);
    expect(result.backend_default).toBe(0.5);
});
