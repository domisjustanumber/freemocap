// The live camera preview through the shared tile of @skellycam/player. Each camera view owns a
// Tile on its canvas and attaches it here. For each image payload, each camera's tile gets its JPEG view and the
// overlay observation of the same frame; the tile decodes, draws the image, and calls the overlay draw on the main
// thread. The tile's own texts stay off: the camera view shows the camera name, the rates and the statistics of the
// overlay, in view pixels (ADR-PKC9), and the charuco line above them (ADR-6GRW).
import {readImagePayload} from '@freemocap/client/images';
import type {Tile} from '@skellycam/player';
import {FrameCadence} from './frame-cadence';
import {SkeletonOverlayRenderer, type OverlayCounts} from './image-overlay/skeleton-overlay-renderer';
import type {SkeletonObservation} from './image-overlay/skeleton-types';
import type {CharucoBoardConfigForPipeline} from '@/store/slices/realtime/realtime-types';

interface LiveTile {
    tile: Tile;
    canvas: HTMLCanvasElement;
    cadence: FrameCadence;
    stats: string | null;  // the statistics of the overlay that the tile drew last
    charucoCorners: number | null;  // the seen corners of its charuco block; null with no such block
}

/** The statistics line of the camera view for one drawn overlay. */
export const overlayStatsText = ({keypoints}: Pick<OverlayCounts, 'keypoints'>, frameNumber: number): string =>
    `${keypoints} keypoints · frame ${frameNumber}`;

/** The charuco line of the camera view. `board` is the board of the applied real-time config; without it (a page
 *  that opened while the pipeline already ran), the line gives no size and no total. */
export function charucoStatsText(seenCorners: number, board: Pick<CharucoBoardConfigForPipeline, 'squares_x' | 'squares_y'> | undefined): string {
    const size = board ? ` ${board.squares_x}x${board.squares_y}` : '';
    const total = board ? ` of ${(board.squares_x - 1) * (board.squares_y - 1)}` : '';
    return `Charuco${size} · ${seenCorners > 0 ? `${seenCorners}${total} inner corners` : 'not seen'}`;
}

export class LiveTiles {
    private readonly tiles = new Map<string, LiveTile>();
    private skeletonVisible = true;

    /** Give `tile` (on `canvas`) the frames of `cameraId`. The returned function detaches it; the caller closes it. */
    attach(cameraId: string, tile: Tile, canvas: HTMLCanvasElement): () => void {
        const entry: LiveTile = {tile, canvas, cadence: new FrameCadence(), stats: null, charucoCorners: null};
        const renderer = new SkeletonOverlayRenderer();
        this.tiles.set(cameraId, entry);
        // the camera label is in the bottomLeft slot of the camera host, so the tile draws none (ADR-PKC9)
        tile.setOptions({showLabel: false, draw: (ctx, info) => {
            // drawData belongs to the shown image: a frame with no observation draws no old detections
            const observation = info.data as SkeletonObservation | null | undefined;
            const counts = this.skeletonVisible && observation ? renderer.draw(ctx, observation, info.width, info.height) : null;
            entry.stats = counts && observation ? overlayStatsText(counts, observation.frame_number) : null;
            entry.charucoCorners = counts?.charucoCorners ?? null;
        }});
        return () => {
            if (this.tiles.get(cameraId) === entry) this.tiles.delete(cameraId);
        };
    }

    /** The tile of `cameraId` for the live preview, or null when it goes: the `setTile` of the camera host. */
    setTile(cameraId: string, tile: Tile | null, canvas: HTMLCanvasElement | null): void {
        if (tile && canvas) this.attach(cameraId, tile, canvas);
        else this.tiles.delete(cameraId);
    }

    /** Give each attached camera tile its image of `payload` and the overlay of that frame (`overlaysByFrame`:
     *  frame number, then camera id), and return the frame number. Throws on a malformed payload. `onDrawn` gets the frame number for each image
     *  that a tile draws. `receivedAtMs` (the clock of the tile timings) is when the frame loop took the frame: the
     *  start of the tile's receive_to_draw. */
    present(
        payload: ArrayBuffer,
        overlaysByFrame: ReadonlyMap<number, ReadonlyMap<string, SkeletonObservation>>,
        onDrawn: (frameNumber: number) => void,
        receivedAtMs?: number,
    ): number {
        const {frameNumber, images} = readImagePayload(payload);
        const overlays = overlaysByFrame.get(frameNumber);
        for (const image of images) {
            const entry = this.tiles.get(image.cameraId);
            if (!entry) continue; // its camera view is not mounted: not yet, or its camera closed
            void entry.tile.update({
                jpeg: image.jpeg,
                // The server sends an upright JPEG (encode_group_payload of frame_rings.py turns it), and the
                // overlay points are in the same upright pixels: the tile must not turn it again.
                rotationCwDeg: 0,
                label: null, rateText: null, cameraState: null, mark: null,
                drawData: overlays?.get(image.cameraId) ?? null,
                receivedAtMs,
            }).then(result => {
                if (result !== 'drawn') return;
                entry.cadence.record(frameNumber);
                onDrawn(frameNumber);
            });
        }
        return frameNumber;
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

    /** The charuco line of `cameraId`: null while its tile draws no block of the charuco detector. */
    getCharucoText(cameraId: string, board: Pick<CharucoBoardConfigForPipeline, 'squares_x' | 'squares_y'> | undefined): string | null {
        const corners = this.tiles.get(cameraId)?.charucoCorners;
        return corners === null || corners === undefined ? null : charucoStatsText(corners, board);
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
