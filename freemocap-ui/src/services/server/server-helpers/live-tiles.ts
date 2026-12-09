// The live camera preview through the shared tile of the skellycam player (src/player/). Each camera view owns a
// Tile on its canvas and attaches it here. For each image payload, each camera's tile gets its JPEG view and the
// overlay observation of the same frame; the tile decodes, draws the image, and calls the overlay draw on the main
// thread. The tile's own texts stay off: the camera view shows the camera name, the rates and the statistics of the
// overlay, in view pixels (ADR-PKC9).
import {readImagePayload} from '@freemocap/client/images';
import type {Tile} from '@/player/index.ts';
import {FrameCadence} from './frame-cadence';
import {SkeletonOverlayRenderer, type OverlayCounts} from './image-overlay/skeleton-overlay-renderer';
import type {SkeletonObservation} from './image-overlay/skeleton-types';

interface LiveTile {
    tile: Tile;
    canvas: HTMLCanvasElement;
    cadence: FrameCadence;
    stats: string | null;  // the statistics of the overlay that the tile drew last
}

/** The statistics line of the camera view for one drawn overlay. */
export const overlayStatsText = ({keypoints, landmarks}: OverlayCounts, frameNumber: number): string =>
    `${keypoints} keypoints · ${landmarks} landmarks · frame ${frameNumber}`;

export class LiveTiles {
    private readonly tiles = new Map<string, LiveTile>();
    private skeletonVisible = true;

    /** Give `tile` (on `canvas`) the frames of `cameraId`. The returned function detaches it; the caller closes it. */
    attach(cameraId: string, tile: Tile, canvas: HTMLCanvasElement): () => void {
        const entry: LiveTile = {tile, canvas, cadence: new FrameCadence(), stats: null};
        const renderer = new SkeletonOverlayRenderer();
        this.tiles.set(cameraId, entry);
        tile.setOptions({draw: (ctx, info) => {
            // drawData belongs to the shown image: a frame with no observation draws no old detections
            const observation = info.data as SkeletonObservation | null | undefined;
            entry.stats = this.skeletonVisible && observation
                ? overlayStatsText(renderer.draw(ctx, observation, info.width, info.height), observation.frame_number) : null;
        }});
        return () => {
            if (this.tiles.get(cameraId) === entry) this.tiles.delete(cameraId);
        };
    }

    /** Give each attached camera tile its image of `payload` and the overlay of that frame (`overlaysByFrame`:
     *  frame number, then camera id). Throws on a malformed payload. `onDrawn` gets the frame number for each image
     *  that a tile draws. */
    present(
        payload: ArrayBuffer,
        overlaysByFrame: ReadonlyMap<number, ReadonlyMap<string, SkeletonObservation>>,
        onDrawn: (frameNumber: number) => void,
    ): {frameNumber: number; cameraIds: string[]} {
        const {frameNumber, images} = readImagePayload(payload);
        const overlays = overlaysByFrame.get(frameNumber);
        for (const image of images) {
            const entry = this.tiles.get(image.cameraId);
            if (!entry) continue; // its camera view is not mounted yet
            void entry.tile.update({
                jpeg: image.jpeg,
                // The server sends an upright JPEG (encode_group_payload of frame_rings.py turns it), and the
                // overlay points are in the same upright pixels: the tile must not turn it again.
                rotationCwDeg: 0,
                label: null, rateText: null, cameraState: null, mark: null,
                drawData: overlays?.get(image.cameraId) ?? null,
            }).then(result => {
                if (result !== 'drawn') return;
                entry.cadence.record(frameNumber);
                onDrawn(frameNumber);
            });
        }
        return {frameNumber, cameraIds: images.map(image => image.cameraId)};
    }

    /** Show or hide the overlays of all tiles; each tile draws again with its current image. */
    setSkeletonVisible(visible: boolean): void {
        if (visible === this.skeletonVisible) return;
        this.skeletonVisible = visible;
        for (const {tile} of this.tiles.values()) tile.setOptions({});
    }

    /** Drawn camera images per second of `cameraId`. */
    getFps(cameraId: string): number | null {
        return this.tiles.get(cameraId)?.cadence.getFps() ?? null;
    }

    /** The statistics line of `cameraId`: null while its tile draws no overlay. */
    getStatsText(cameraId: string): string | null {
        return this.tiles.get(cameraId)?.stats ?? null;
    }

    /** Per-camera display size in physical pixels (CSS size x devicePixelRatio), read from the tile canvases. */
    getDisplaySizes(): Record<string, {width: number; height: number}> {
        const sizes: Record<string, {width: number; height: number}> = {};
        const dpr = globalThis.devicePixelRatio || 1;
        for (const [cameraId, {canvas}] of this.tiles) {
            sizes[cameraId] = {width: canvas.clientWidth * dpr, height: canvas.clientHeight * dpr};
        }
        return sizes;
    }
}
