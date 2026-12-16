import type {DiagnosticsFrame, DiagnosticsCallback} from './transport/TransportService';
import {applyTaskSnapshot} from './task-progress';
import {subscribeToStreamErrors} from './stream-errors';

// ServerContextProvider.tsx
//
// Thin consumer of TransportService. TransportService owns the WebSocket, the
// CBOR decode, and the kind-keyed dispatch; this provider subscribes to it and
// owns the Redux dispatch + frame/image rendering. It retains:
//   - the inbound frameAcknowledgment (displayImageSizes) send loop;
//   - the LiveTiles wiring (each camera view's shared tile: image + overlay);
//   - the subscriber-hook surface (now backed by TransportService subscribers);

import React, {ReactNode, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import { ServerContext, type ServerContextValue } from './server-context';
export { useServer, useServerOptional, ServerContext, type ServerContextValue } from './server-context';

import {ConnectionState} from "@/services/server/server-helpers/websocket-connection";
import {LiveTiles} from "@/services/server/server-helpers/live-tiles";
import {shareTileTimings} from "@/services/server/server-helpers/tile-timings-channel";
import {CHECK_INTERVAL_MS, createSilenceWatchdog} from "@/services/server/server-helpers/silence-watchdog";
import {TileTimings, type Tile} from "@skellycam/player";
import {serverUrls} from "@/services";
import {FramerateStore} from "@/services/server/server-helpers/framerate-store";
import {LogStore} from "@/services/server/server-helpers/log-store";
import {
    KeypointsCallback,
    KeypointsFrame,
    ModelFramesCallback,
} from "@/components/viewport3d/KeypointsSourceContext";
import {store} from "@/store";

import {serverStateReceived, wsConnectionChanged, serverDisconnected, streamErrorReceived} from "@/store/slices/connection/connection-slice";
import type {CameraGroupSnapshot} from "@/store/slices/connection/connection-types";
import {modelsReceived} from "@/store/slices/model";
import {conventionReceived} from "@/store/slices/convention";
import {camerasReceived} from "@/store/slices/camera-layout";
import {selectIsPaused} from "@skellycam/cameras";
import {framePass} from "@/services/server/server-helpers/frame-pass";

import {TransportService} from "@/services/server/transport/TransportService";
import {
    OverlayLayer,
    type ResolvedModelFrame,
} from "@/services/server/transport/frame-types";
import type {
    CalibratedCamera,
    ModelDefinition,
    ProgressMessage,
} from "@/services/server/transport/message-contract";
import {appendOverlay, type SkeletonObservation} from "@/services/server/server-helpers/image-overlay";
import {CHARUCO_TRACKER_ID, seenCharucoCorners} from "@/services/server/server-helpers/image-overlay/skeleton-overlay-renderer";

// Compare two already-sorted string arrays without allocating
function sortedArraysEqual(a: string[], b: string[]): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return false;
    }
    return true;
}

export const ServerContextProvider: React.FC<{ children: ReactNode }> = ({children}) => {
    const [isConnected, setIsConnected] = useState<boolean>(false);
    const [isFailed, setIsFailed] = useState<boolean>(false);
    const [connectedCameraIds, setConnectedCameraIds] = useState<string[]>([]);
    const [gridCameraIds, setGridCameraIds] = useState<string[]>([]);
    const [tileTimings] = useState(() => new TileTimings());

    // Service instances
    const transportRef = useRef<TransportService | null>(null);
    const connectionRequestedRef = useRef(false);
    const [liveTiles] = useState(() => new LiveTiles());
    const framerateStoreRef = useRef<FramerateStore>(new FramerateStore());
    const [logStore] = useState(() => new LogStore());
    const logStoreRef = useRef<LogStore>(logStore);



    // Held model/cameras (for overlay image sizes + connections).
    const modelsRef = useRef<ModelDefinition[] | null>(null);
    const modelsSubscribersRef = useRef<Set<(models: ModelDefinition[]) => void>>(new Set());
    const camerasRef = useRef<CalibratedCamera[] | null>(null);

    // 3D data refs and subscriber sets (backed by TransportService below).
    const keypointsRef = useRef<KeypointsFrame | null>(null);
    const keypointsSubscribersRef = useRef<Set<KeypointsCallback>>(new Set());
    const diagnosticsRef = useRef<DiagnosticsFrame | null>(null);
    const diagnosticsSubscribersRef = useRef<Set<DiagnosticsCallback>>(new Set());
    const modelFramesRef = useRef<ResolvedModelFrame[] | null>(null);
    const modelFramesSubscribersRef = useRef<Set<ModelFramesCallback>>(new Set());

    const pendingPayloadRef = useRef<ArrayBuffer | null>(null);
    const pendingAckFrameNumberRef = useRef<number | null>(null);
    const frameLoopRef = useRef<number | null>(null);
    const pendingOverlaysRef = useRef<Map<number, Map<string, SkeletonObservation>>>(new Map());
    const boardSeenAtRef = useRef<Map<string, number>>(new Map());

    // Initialize services once
    useEffect(() => {
        let disposed = false;
        logStoreRef.current.start();
        transportRef.current = new TransportService({
            url: serverUrls.getWebSocketUrl(),
        });

        const subs: (() => void)[] = [];
        const transport = transportRef.current;
        subs.push(subscribeToStreamErrors(transport, message => store.dispatch(streamErrorReceived(message))));
        subs.push(transport.subscribeToDiagnostics((frame) => {
            diagnosticsRef.current = frame;
            for (const cb of diagnosticsSubscribersRef.current) cb(frame);
        }));

        subs.push(transport.subscribeToKeypoints((frame) => {
            const kf: KeypointsFrame = { pointNames: frame.names, pointSources: frame.sources };
            keypointsRef.current = kf;
            for (const cb of keypointsSubscribersRef.current) cb(kf);
        }));
        subs.push(transport.subscribeToModelFrames((models) => {
            modelFramesRef.current = models;
            for (const cb of modelFramesSubscribersRef.current) cb(models);
        }));
        subs.push(transport.subscribeToOverlay((overlay) => {
            if (overlay.layer !== OverlayLayer.DETECTIONS
                && overlay.layer !== OverlayLayer.REPROJECTIONS
                && overlay.layer !== OverlayLayer.BOXES) return;
            // Each charuco block counts, also of a frame that no tile draws (the warnings of a calibration recording).
            if (overlay.trackerId === CHARUCO_TRACKER_ID && seenCharucoCorners(overlay) > 0) boardSeenAtRef.current.set(overlay.cameraId, Date.now());
            const dims = overlay.imageSize
                ?? camerasRef.current?.find((c) => c.id === overlay.cameraId)?.image_size;
            const frameOverlays = pendingOverlaysRef.current.get(overlay.frameNumber)
                ?? new Map<string, SkeletonObservation>();
            const observation: SkeletonObservation = frameOverlays.get(overlay.cameraId) ?? {
                camera_id: overlay.cameraId,
                frame_number: overlay.frameNumber,
                image_width: dims?.[0] ?? 0,
                image_height: dims?.[1] ?? 0,
                pointLayers: [], landmarkLayers: [], boxLayers: [],
            };
            // Appended, not assigned: several detectors overlay the SAME camera in one
            // frame (a pose detector and a charuco detector), and assigning let whichever
            // arrived last erase the other. Rows are name-keyed, so the union is lossless.
            const overlayModel = overlay.layer === OverlayLayer.REPROJECTIONS
                ? modelsRef.current?.find((model) => model.model_id === overlay.modelId) : undefined;
            appendOverlay(observation, overlay, overlayModel?.connections);
            frameOverlays.set(overlay.cameraId, observation);
            pendingOverlaysRef.current.set(overlay.frameNumber, frameOverlays);
        }));
        // Static-model + kind subscribers → Redux (change-detected on the transport).
        subs.push(transport.subscribeToModels((models) => {
            modelsRef.current = models;
            store.dispatch(modelsReceived(models));
            for (const cb of modelsSubscribersRef.current) cb(models);
        }));
        subs.push(transport.subscribeToConvention((convention) => {
            store.dispatch(conventionReceived(convention));
        }));
        subs.push(transport.subscribeToCameras((cameras) => {
            camerasRef.current = cameras;
            store.dispatch(camerasReceived(cameras));
        }));
        subs.push(transport.subscribeToLog((record) => {
            logStoreRef.current.add(record);
        }));
        subs.push(transport.subscribeToFramerate((message) => {
            framerateStoreRef.current.updateBackend(message.backend_framerate);
        }));
        subs.push(transport.subscribeToAppState((message) => {
            const previousPid = store.getState().connection.serverPid;
            if (previousPid !== null && previousPid !== message.server_pid) {
                store.dispatch(serverDisconnected());
                store.dispatch(wsConnectionChanged(true));
            }
            store.dispatch(serverStateReceived(message));
            // The server states which cameras are open. An image frame never adds or keeps a tile: a late one can come
            // after the cameras closed. The view of a closed, failed or dead camera unmounts and closes its tile.
            // A tile for each camera of a live group, also a failed one: its tile shows why, with Retry and Close.
            const {gridIds, openIds} = liveCameraIdsOf(store.getState().connection.cameraGroups);
            setConnectedCameraIds(prevIds => sortedArraysEqual(prevIds, openIds) ? prevIds : openIds);
            setGridCameraIds(prevIds => sortedArraysEqual(prevIds, gridIds) ? prevIds : gridIds);
        }));
        subs.push(transport.subscribeToProgress((message) => handleProgress(message)));

        const handleBeforeUnload = (): void => {
            logStoreRef.current?.persistNow();
        };
        window.addEventListener('beforeunload', handleBeforeUnload);

        // Silence on an open socket is a lost server: drop the socket so the state below clears, then try again.
        const watchdog = createSilenceWatchdog(() => {
            transport.disconnect();
            if (connectionRequestedRef.current) transport.connect();
        });
        subs.push(transport.subscribeToMessages(() => watchdog.message()));
        const watchdogTimer = window.setInterval(watchdog.tick, CHECK_INTERVAL_MS);
        subs.push(() => window.clearInterval(watchdogTimer));

        const handleStateChange = (newState: ConnectionState): void => {
            const connected = newState === ConnectionState.CONNECTED;
            setIsConnected(connected);
            store.dispatch(wsConnectionChanged(connected));
            setIsFailed(newState === ConnectionState.FAILED);
            if (connected) watchdog.connected(); else watchdog.disconnected();

            // A lost socket goes to RECONNECTING first: clear at once there too, no frames and no camera count.
            if (newState === ConnectionState.DISCONNECTED || newState === ConnectionState.FAILED
                || newState === ConnectionState.RECONNECTING) {
                pendingPayloadRef.current = null;
                pendingAckFrameNumberRef.current = null;
                pendingOverlaysRef.current.clear();
                framerateStoreRef.current.clear();
                keypointsRef.current = null;
                modelFramesRef.current = null;
                modelsRef.current = null;
                camerasRef.current = null;
                setConnectedCameraIds([]);
                setGridCameraIds([]);
                transport.reset();
                store.dispatch(serverDisconnected());
            }
        };

        const recordDrawn = (frameNumber: number): void => {
            if (!disposed) framerateStoreRef.current.recordFrontendFrame(frameNumber);
        };

        // Each camera's tile gets the JPEG view of its image and the overlay of the SAME frame. The tile keeps
        // only the newest update whose decode has not started (newest wins), so no in-flight flag is needed here.
        const presentPayload = (payload: ArrayBuffer): void => {
            // The frame loop acknowledged this frame in the same pass: the page-to-screen time starts here.
            const frameNumber = liveTiles.present(payload, pendingOverlaysRef.current, recordDrawn, tileTimings.now());
            for (const key of pendingOverlaysRef.current.keys()) {
                if (key < frameNumber - 5) pendingOverlaysRef.current.delete(key);
            }
        };

        subs.push(transport.subscribeToImages((buf, frameNumber) => {
            pendingAckFrameNumberRef.current = frameNumber;
            pendingPayloadRef.current = buf;
        }));

        const processFrameLoop = (): void => {
            framePass({ack: pendingAckFrameNumberRef, payload: pendingPayloadRef, overlays: pendingOverlaysRef},
                selectIsPaused(store.getState()),
                frameNumber => transport.send({
                    type: 'frameAcknowledgment',
                    frameNumber,
                    displayImageSizes: liveTiles.getDisplaySizes(),
                }),
                payload => {
                    try {
                        presentPayload(payload);
                    } catch (err) {
                        console.error('Error processing frame:', err);
                    }
                });

            frameLoopRef.current = requestAnimationFrame(processFrameLoop);
        };

        frameLoopRef.current = requestAnimationFrame(processFrameLoop);

        transport.on('state-change', handleStateChange);
        if (connectionRequestedRef.current) transport.connect();

        return () => {
            disposed = true;
            for (const unsub of subs) unsub();
            window.removeEventListener('beforeunload', handleBeforeUnload);
            transport.off('state-change', handleStateChange);
            transport.disconnect();
            transportRef.current = null;
            pendingPayloadRef.current = null;
            pendingAckFrameNumberRef.current = null;
            pendingOverlaysRef.current.clear();
            logStoreRef.current?.dispose();
            if (frameLoopRef.current !== null) {
                cancelAnimationFrame(frameLoopRef.current);
                frameLoopRef.current = null;
            }
        };
    }, [liveTiles, tileTimings]);

    // The pipeline metrics window reads the decode and draw timings of the tiles over a window-to-window channel.
    useEffect(() => shareTileTimings(tileTimings), [tileTimings]);

    const connect = useCallback((): void => {
        connectionRequestedRef.current = true;
        transportRef.current?.connect();
    }, []);

    const disconnect = useCallback((): void => {
        connectionRequestedRef.current = false;
        transportRef.current?.disconnect();
    }, []);

    const sendWebsocketMessage = useCallback((data: string | object): void => {
        transportRef.current?.send(data);
    }, []);

    const setTile = useCallback((cameraId: string, tile: Tile | null, canvas: HTMLCanvasElement | null): void => {
        liveTiles.setTile(cameraId, tile, canvas);
    }, [liveTiles]);
    const getTileTimings = useCallback((): TileTimings => tileTimings, [tileTimings]);

    const getFps = useCallback((cameraId: string): number | null => {
        return liveTiles.getFps(cameraId);
    }, [liveTiles]);

    const getOverlayStats = useCallback((cameraId: string): string | null => liveTiles.getStatsText(cameraId), [liveTiles]);
    const getCharucoStats = useCallback((cameraId: string): string | null =>
        liveTiles.getCharucoText(cameraId, store.getState().realtime.pipelineConfig.camera_node_config.charuco_board), [liveTiles]);
    const getBoardSeenAt = useCallback((cameraId: string): number | null => boardSeenAtRef.current.get(cameraId) ?? null, []);

    const getFramerateStore = useCallback((): FramerateStore => {
        return framerateStoreRef.current;
    }, []);

    const getLogStore = useCallback((): LogStore => {
        return logStoreRef.current;
    }, []);

    const subscribeToKeypoints = useCallback((cb: KeypointsCallback): () => void => {
        keypointsSubscribersRef.current.add(cb);
        return () => { keypointsSubscribersRef.current.delete(cb); };
    }, []);

    const subscribeToModelFrames = useCallback((cb: ModelFramesCallback): () => void => {
        // Replay what is held: a subscriber that joins mid-stream (worker recreation,
        // remount) would otherwise render nothing until the next frame arrives.
        const existing = modelFramesRef.current;
        if (existing) cb(existing);
        modelFramesSubscribersRef.current.add(cb);
        return () => { modelFramesSubscribersRef.current.delete(cb); };
    }, []);

    const subscribeToDiagnostics = useCallback((cb: DiagnosticsCallback): () => void => {
        diagnosticsSubscribersRef.current.add(cb);
        cb(diagnosticsRef.current);
        return () => {diagnosticsSubscribersRef.current.delete(cb);};
    }, []);
    const getLatestDiagnostics = useCallback((): DiagnosticsFrame | null => diagnosticsRef.current, []);

    const getLatestModelFrames = useCallback((): ResolvedModelFrame[] | null => {
        return modelFramesRef.current;
    }, []);

    const subscribeToModels = useCallback((cb: (models: ModelDefinition[]) => void): () => void => {
        // Replay the held definitions: a subscriber joining mid-stream (worker recreation,
        // remount) would otherwise wait for a model_sequence change that never comes on a
        // stable pipeline.
        const existing = modelsRef.current;
        if (existing) cb(existing);
        modelsSubscribersRef.current.add(cb);
        return () => { modelsSubscribersRef.current.delete(cb); };
    }, []);

    const getModels = useCallback((): ModelDefinition[] | null => {
        return modelsRef.current;
    }, []);

    const getLatestKeypoints = useCallback((): KeypointsFrame | null => {
        return keypointsRef.current;
    }, []);

    // Only the skeleton flag is applied: the Charuco points are detection layers of the same overlay.
    const setOverlayVisibility = useCallback((_charuco: boolean, skeleton: boolean): void => {
        liveTiles.setSkeletonVisible(skeleton);
    }, [liveTiles]);

    const updateServerConnection = useCallback((host: string, port: number): void => {
        const currentUrl = serverUrls.getWebSocketUrl();
        serverUrls.setHost(host);
        serverUrls.setPort(port);
        const newUrl = serverUrls.getWebSocketUrl();
        const transport = transportRef.current;
        if (transport && newUrl !== currentUrl) {
            transport.updateUrl(newUrl);
            transport.disconnect();
            if (connectionRequestedRef.current) transport.connect();
        }
    }, []);

    const contextValue = useMemo(() => ({
        isConnected,
        isFailed,
        connect,
        disconnect,
        sendWebsocketMessage,
        setTile,
        getTileTimings,
        getFps,
        getOverlayStats,
        getCharucoStats,
        getBoardSeenAt,
        getFramerateStore,
        getLogStore,
        connectedCameraIds,
        gridCameraIds,
        updateServerConnection,
        subscribeToKeypoints,
        getLatestKeypoints,
        setOverlayVisibility,
        subscribeToModels,
        getModels,
        subscribeToModelFrames,
        getLatestModelFrames, subscribeToDiagnostics, getLatestDiagnostics,
    }), [isConnected, isFailed, connectedCameraIds, gridCameraIds, connect, disconnect, sendWebsocketMessage,
        setTile, getTileTimings, getFps, getOverlayStats, getCharucoStats, getBoardSeenAt, getFramerateStore, getLogStore,
        updateServerConnection, subscribeToKeypoints, getLatestKeypoints, setOverlayVisibility,
        subscribeToModels, getModels, subscribeToModelFrames, getLatestModelFrames, subscribeToDiagnostics, getLatestDiagnostics]);

    return (
        <ServerContext.Provider value={contextValue}>
            {children}
        </ServerContext.Provider>
    );
};

/** The states in which a camera streams, as in the preview of SkellyCam. */
const STREAMING = new Set(['checking', 'too_slow', 'ready', 'recording', 'adjusting']);

/** Each camera of the live camera groups, in the order of the camera index, then id; and the cameras that stream. */
function liveCameraIdsOf(groups: CameraGroupSnapshot[]): {gridIds: string[]; openIds: string[]} {
    const cameras = groups.filter(group => group.alive).flatMap(group => Object.entries(group.configs).map(([id, config]) =>
        ({id, index: (config as {camera_index?: number}).camera_index ?? Number.MAX_SAFE_INTEGER,
          state: group.cameras?.[id]?.status?.state ?? null})));
    cameras.sort((a, b) => a.index - b.index || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return {gridIds: cameras.map(camera => camera.id),
            openIds: cameras.filter(camera => camera.state !== null && STREAMING.has(camera.state)).map(camera => camera.id)};
}

function handleProgress(message: ProgressMessage): void {
    applyTaskSnapshot(message.snapshot, store.getState().pipelines, store.dispatch);
}
