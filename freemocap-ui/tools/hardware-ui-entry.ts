// Test-only instrumentation around the real application, its production workers and its camera tiles.
// This entry is never imported by the normal application build.
import {TransportService} from '../src/services/server/transport/TransportService';
import {LiveTiles} from '../src/services/server/server-helpers/live-tiles';
import type {TileUpdate} from '../src/player/index.ts';
import {store} from '../src/store';

const probe: any = (window as any).__hardwareProbe;
let latestFrame: any;
probe.readChannelStats = () => ['trackers', 'instances'].flatMap(collection =>
    (latestFrame?.[collection] ?? []).flatMap((source:any) => source.channels.filter((channel:any) =>
        !channel.camera_id).map((channel:any) => {
        const values = new Float32Array(channel.data.slice().buffer);
        return {collection, modelId:source.model_id, kind:channel.kind, rows:values.length/channel.columns.length,
            components:channel.columns.map((name:string, offset:number) => {
                let minimum=Infinity, maximum=-Infinity, finiteCount=0;
                for(let index=offset;index<values.length;index+=channel.columns.length)if(Number.isFinite(values[index])) {
                    finiteCount++;minimum=Math.min(minimum,values[index]);maximum=Math.max(maximum,values[index]);
                }
                return {name,finiteCount,minimum:finiteCount?minimum:null,maximum:finiteCount?maximum:null};
            })};
    })));
probe.readCameraState = () => store.getState().cameras.cameras.map(camera => ({id:camera.id,
    actualConfig:camera.actualConfig, desiredConfig:camera.desiredConfig}));
function timedMethod(target: any, name: string, label: string) {
    const original = target[name];
    if (typeof original !== 'function') throw new Error(`Missing instrumented method ${name}`);
    target[name] = function (...args: any[]) {
        const started = performance.now();
        try { return original.apply(this, args); }
        finally { probe.sample(label, performance.now() - started); }
    };
}
timedMethod(TransportService.prototype, 'dispatchBytes', 'messageDispatchMs');
timedMethod(TransportService.prototype, 'handleFrame', 'frameDispatchMs');
const handleFrame = (TransportService.prototype as any).handleFrame;
(TransportService.prototype as any).handleFrame = function (frame: any) {
    latestFrame = frame;
    probe.frames.push({arrivalMs: performance.now(), frameNumber: frame.frame_number,
        diagnosticsPresent: frame.diagnostics != null, trackerCount: frame.trackers.length,
        instanceCount: frame.instances.length});
    return handleFrame.call(this, frame);
};
// Each camera tile update: from the payload to its decode and draw on the main thread ('drawn'), or 'superseded'.
let presented: {frameNumber: number | null}[] = [];
const present = LiveTiles.prototype.present;
LiveTiles.prototype.present = function (...args: Parameters<typeof present>) {
    presented = [];
    const result = present.apply(this, args);
    for (const update of presented) update.frameNumber = result.frameNumber;
    return result;
};
const attach = LiveTiles.prototype.attach;
LiveTiles.prototype.attach = function (cameraId, tile, canvas) {
    const update = tile.update.bind(tile);
    tile.update = async (u: TileUpdate) => {
        const record = {frameNumber: null as number | null};
        presented.push(record);
        const started = performance.now();
        probe.canvasSubmissions.push({cameraId, accepted: true, submittedMs: started});
        probe.decodeActive++;
        probe.decodeMaximum = Math.max(probe.decodeMaximum, probe.decodeActive);
        try {
            const result = await update(u);
            if (result === 'drawn') {
                probe.sample('decodeRoundTripMs', performance.now() - started);
                probe.decodedFrames.push({cameraId, frameNumber: record.frameNumber, completedMs: performance.now()});
            }
            return result;
        } finally { probe.decodeActive--; }
    };
    return attach.call(this, cameraId, tile, canvas);
};

await import('../src/main');
