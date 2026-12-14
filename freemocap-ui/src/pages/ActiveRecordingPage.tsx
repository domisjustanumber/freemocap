import React, {useCallback, useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {Footer} from '@/components/ui-components/Footer';
import ErrorBoundary from '@/components/common/ErrorBoundary';
import {RecordingStatusPanel} from '@/components/common/RecordingStatusPanel';
import {useRecordingStatus} from '@/hooks/useRecordingStatus';
import {useAppSelector} from '@/store';
import {
    selectActiveRecordingBaseDirectory,
    selectActiveRecordingFullPath,
    selectActiveRecordingName,
    selectActiveRecordingOrigin,
    selectActiveRecordingStructure,
} from '@/store/slices/active-recording/active-recording-slice';
import {useElectronIPC} from '@/services';
import {useTranslation} from 'react-i18next';
import {useBlender} from "@/hooks/useBlender";
import {RecordingPathPanel} from '@/components/control-panels/recording-info-panel/RecordingPathPanel';
import {RecordingControlPanel} from '@/components/control-panels/recording-info-panel/RecordingControlPanel';
import {MocapPanel} from '@/components/control-panels/mocap-control-panel/MocapPanel';
import ButtonSm from '@/components/ui-components/ButtonSm';
import '@/components/common/recording-panels.css';
import {isSandboxedInstall} from '@/constants/install-kind';
import {BlenderHandOffModal} from '@/components/blender-hand-off/BlenderHandOffModal';

const ORIGIN_LABEL: Record<string, string> = {
    'pending-capture': 'Pending capture',
    'just-captured': 'Just captured',
    'browsed': 'Browsed',
    'auto-latest': 'Auto-loaded',
};

const ActiveRecordingPage: React.FC = () => {
    const {t} = useTranslation();
    const navigate = useNavigate();
    const {api} = useElectronIPC();

    const {triggerOpenInBlender} = useBlender();
    const [handOffOpen, setHandOffOpen] = useState(false);

    const recordingName = useAppSelector(selectActiveRecordingName);
    const baseDirectory = useAppSelector(selectActiveRecordingBaseDirectory);
    const fullPath = useAppSelector(selectActiveRecordingFullPath);
    const origin = useAppSelector(selectActiveRecordingOrigin);
    const structure = useAppSelector(selectActiveRecordingStructure);
    const {
        status,
        isLoading: statusLoading,
        error: statusError,
        refresh: refreshStatus,
    } = useRecordingStatus(recordingName, {
        autoFetch: !!recordingName,
        recordingParentDirectory: baseDirectory,
    });

    const handleOpenFolder = useCallback(async () => {
        if (!fullPath) return;
        try {
            await api?.fileSystem.openFolder.mutate({path: fullPath});
        } catch (err) {
            console.error('Failed to open recording folder:', err);
        }
    }, [fullPath, api]);

    const handleOpenInBlender = useCallback(async () => {
        if (!fullPath) return;
        // The snap and the Flatpak cannot start Blender (ADR-VM15).
        if (isSandboxedInstall()) { setHandOffOpen(true); return; }
        void triggerOpenInBlender(fullPath);
    }, [structure?.blendPath, triggerOpenInBlender]);

    return (
        <div className="active-recording-page flex flex-col w-full overflow-y overflow-hidden bg-dark h-full">
            <div className="flex flex-col p-2 gap-2">
                <ErrorBoundary>
                    {!recordingName ? (
                        <div className="active-recording-empty pl-4 pr-4">
                            <div className="flex flex-col gap-2">
                                <p className="active-recording-empty-note text sm text-gray">
                                    No active recording. This folder will be created when you start recording.
                                </p>
                                <div className="flex flex-row gap-1 mt-1">
                                    <ButtonSm text="Go to Streaming" buttonType="secondary" onClick={() => navigate('/streaming')}/>
                                    <ButtonSm text="Browse recordings" buttonType="secondary" onClick={() => navigate('/browse')}/>
                                </div>
                            </div>
                            <RecordingPathPanel />
                            <RecordingControlPanel />
                        </div>
                    ) : (
                        <>
                            <div className="p-2 br-1 border-1 border-mid-black">
                                <div className="flex flex-row items-center gap-1 mb-1 flex-wrap">
                                    <p className="text bg text-white m-0 font-mono">
                                        {recordingName}
                                    </p>
                                    {origin && (
                                        <span className="tag text sm">
                                            {ORIGIN_LABEL[origin] ?? origin}
                                        </span>
                                    )}
                                </div>
                                <p
                                    title={fullPath ?? ''}
                                    className="text sm text-gray m-0 font-mono truncate"
                                >
                                    {fullPath}
                                </p>
                                <div className="flex flex-row gap-1 mt-2 flex-wrap">
                                    <ButtonSm text={t('openFolder')} iconClass="load-icon" buttonType="secondary"
                                        onClick={() => void handleOpenFolder()}/>
                                    <ButtonSm text="Open in Playback" iconClass="play-icon" buttonType="secondary"
                                        onClick={() => navigate('/playback')}/>
                                    <ButtonSm text={isSandboxedInstall() ? 'Export to Blender' : 'Open in Blender'} iconClass="expand-icon" buttonType="secondary"
                                        onClick={() => void handleOpenInBlender()}/>
                                    <BlenderHandOffModal open={handOffOpen} onClose={() => setHandOffOpen(false)} recordingFolderPath={fullPath}/>
                                    <ButtonSm text="Browse recordings" iconClass="load-icon" buttonType="secondary"
                                        onClick={() => navigate('/browse')}/>
                                </div>
                            </div>

                            <div className="p-2 br-1 border-1 border-mid-black">
                                <p className="active-recording-heading text md text-white m-0">Pipeline stages</p>
                                <RecordingStatusPanel
                                    status={status}
                                    isLoading={statusLoading}
                                    error={statusError}
                                    onRefresh={refreshStatus}
                                    defaultExpanded
                                    recordingFolderPath={fullPath}
                                />
                            </div>

                            <MocapPanel/>
                        </>
                    )}
                </ErrorBoundary>
            </div>
            <footer className="p-1">
                <Footer/>
            </footer>
        </div>
    );
};

const PathRow: React.FC<{ label: string; value: string }> = ({label, value}) => (
    <div className="flex flex-row gap-1 items-center">
        <span className="active-recording-path-label text sm text-gray">{label}</span>
        <span
            className="text sm font-mono truncate"
        >
            {value}
        </span>
    </div>
);

export default ActiveRecordingPage;
