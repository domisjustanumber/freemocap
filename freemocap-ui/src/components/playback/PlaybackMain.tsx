// The tiles and the 3D view of a recording. The data provider and the tile grid keep one place in the tree for both
// layouts, so a 3D view change does not mount them again: no new load, the run choice stays, and the tiles keep their
// canvases (ADR-QCY3). Only the handle and the 3D panel come and go.
import React from 'react';
import {Panel, PanelGroup, PanelResizeHandle} from 'react-resizable-panels';
import {RecordingPlaybackPanel, RecordingPlaybackProvider} from '@/components/viewport3d/RecordingPlaybackProvider';

interface PlaybackMainProps {
    show3dView: boolean;
    direction: 'horizontal' | 'vertical';
    /** A change mounts the panels again: "Reset layout" and a change of the layout direction. */
    panelsKey: string;
    grid: React.ReactNode;
    /** The 3D canvas. */
    viewport: React.ReactNode;
    provider: Omit<React.ComponentProps<typeof RecordingPlaybackProvider>, 'children'>;
}

export const PlaybackMain = ({show3dView, direction, panelsKey, grid, viewport, provider}: PlaybackMainProps): React.ReactElement => (
    <RecordingPlaybackProvider {...provider}>
        <PanelGroup key={panelsKey} direction={direction}>
            <Panel id="playback-tiles" order={1} defaultSize={60} minSize={20}>
                <div className="playback-mode-video-feed-container br-2 flex flex-col h-full">
                    {grid}
                </div>
            </Panel>
            {show3dView && <PanelResizeHandle
                className="resizable-component"
                style={{
                    width: "4px",
                    cursor: "col-resize",
                    backgroundColor: "var(--color-surface-active)",
                }}
            />}
            {show3dView && <Panel id="playback-viewport" order={2} defaultSize={40} minSize={10}>
                <div className="h-full">
                    <RecordingPlaybackPanel>{viewport}</RecordingPlaybackPanel>
                </div>
            </Panel>}
        </PanelGroup>
    </RecordingPlaybackProvider>
);
