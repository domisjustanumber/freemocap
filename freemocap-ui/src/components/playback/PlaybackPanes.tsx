// The playback pane of the shown recording (ADR-BDY2): the shared player for a take that opens, else the <video>
// player. Each pane has its own controller: only one controller and one key handler are mounted at a time.
import React from 'react';
import {useTranslation} from 'react-i18next';
import type {TakePlayer} from '@/player/index.ts';
import {SyncedVideoPlayer} from './SyncedVideoPlayer';
import {TakeGrid} from './TakeTile';
import {usePlaybackController} from './usePlaybackController';
import {useTakeController, useTakeRoute, type PlaybackSurface} from './useTakeController';

interface PaneProps {
    args: Parameters<typeof usePlaybackController>[0];
    manualColumns: number | null;
    resetKey: number;
    /** The host view around the tiles: the 3D viewport, the error line and the controls. */
    render: (controller: PlaybackSurface, grid: React.ReactNode) => React.ReactNode;
}

const VideoPane: React.FC<PaneProps> = ({args, manualColumns, resetKey, render}) => {
    const controller = usePlaybackController(args);
    return render(controller, <SyncedVideoPlayer videos={args.videos} manualColumns={manualColumns} resetKey={resetKey} controller={controller}/>);
};

const TakePane: React.FC<PaneProps & {player: TakePlayer}> = ({player, args, manualColumns, resetKey, render}) => {
    const controller = useTakeController({player, ...args});
    return render(controller, <TakeGrid player={player} controller={controller} manualColumns={manualColumns} resetKey={resetKey}/>);
};

/** `eligible`: the app runs in Electron, the source is the synchronized videos and the server is local. */
export const PlaybackPanes: React.FC<PaneProps & {folder: string | null; eligible: boolean}> = ({folder, eligible, args, ...rest}) => {
    const {t} = useTranslation();
    const route = useTakeRoute(folder, eligible);
    return <>
        {route?.note && <p role="status" data-testid="take-note" className="text sm">{t('takeOpensInVideoPlayer', {reason: route.note})}</p>}
        {/* while the open runs, the video pane shows no video: it stays mounted when the folder is no take */}
        {route?.player
            ? <TakePane player={route.player} args={args} {...rest}/>
            : <VideoPane args={route ? args : {...args, videos: []}} {...rest}/>}
    </>;
};
