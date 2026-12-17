import type {DiagnosticsFrame, DiagnosticsCallback} from './transport/TransportService';
import { createContext, useContext } from 'react';
import type { FramerateStore } from './server-helpers/framerate-store';
import type { LogStore } from './server-helpers/log-store';
import type { KeypointsCallback, KeypointsFrame, ModelFramesCallback, ModelsCallback } from '@/components/viewport3d/KeypointsSourceContext';
import type { ResolvedModelFrame } from './transport/frame-types';
import type { ModelDefinition } from './transport/message-contract';
import type { Tile, TileTimings } from '@skellycam/player';

export interface ServerContextValue {
    subscribeToDiagnostics: (cb: DiagnosticsCallback) => () => void;
    getLatestDiagnostics: () => DiagnosticsFrame | null;
    isConnected: boolean;
    isFailed: boolean;
    connect: () => void;
    disconnect: () => void;
    sendWebsocketMessage: (data: string | object) => void;
    /** Give the live frames of `cameraId` to the shared tile on `canvas`, or stop with null. The caller closes the tile. */
    setTile: (cameraId: string, tile: Tile | null, canvas: HTMLCanvasElement | null) => void;
    /** The timing handles of the tiles; FreeMoCap reads no summary of them. */
    getTileTimings: () => TileTimings;
    /** Drawn camera images per second of `cameraId`. */
    getFps: (cameraId: string) => number | null;
    /** The statistics line of the overlay that the tile of `cameraId` drew last; null with no overlay (ADR-PKC9). */
    getOverlayStats: (cameraId: string) => string | null;
    /** The charuco line of `cameraId`, with the board of the applied real-time config; null while the tile draws no
     *  block of the charuco detector (ADR-6GRW). */
    getCharucoStats: (cameraId: string) => string | null;
    /** The time (`Date.now()`) of the last live charuco block of `cameraId` with an inner corner; null before the
     *  first (ADR-GKX4). */
    getBoardSeenAt: (cameraId: string) => number | null;
    getFramerateStore: () => FramerateStore;
    getLogStore: () => LogStore;
    connectedCameraIds: string[];
    /** Each camera of the camera groups of the server, in the order of its camera index: the tiles of the grid. */
    gridCameraIds: string[];
    updateServerConnection: (host: string, port: number) => void;
    subscribeToKeypoints: (cb: KeypointsCallback) => () => void;
    getLatestKeypoints: () => KeypointsFrame | null;
    setOverlayVisibility: (charuco: boolean, skeleton: boolean) => void;
    /** The static model definitions, emitted only when the model set changes. */
    subscribeToModels: (cb: ModelsCallback) => () => void;
    getModels: () => ModelDefinition[] | null;
    /** Every tracked model's per-frame numbers — origins, landmarks, rotations, fitted
     *  lengths and derived points, one entry per tracked thing. */
    subscribeToModelFrames: (cb: ModelFramesCallback) => () => void;
    getLatestModelFrames: () => ResolvedModelFrame[] | null;
}

export const ServerContext = createContext<ServerContextValue | null>(null);

export const useServer = (): ServerContextValue => {
    const context = useContext(ServerContext);
    if (!context) throw new Error('useServer must be used within ServerContextProvider');
    return context;
};

/** Returns null when called outside ServerContextProvider (e.g. in a Web Worker). */
export const useServerOptional = (): ServerContextValue | null => {
    return useContext(ServerContext);
};
