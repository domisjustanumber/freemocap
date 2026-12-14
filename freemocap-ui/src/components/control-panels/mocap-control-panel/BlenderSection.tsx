import {BlenderPackageSettings} from '@/components/common/BlenderPackageSettings';
import React from 'react';
import {useBlender} from '@/hooks/useBlender';
import {useElectronIPC} from '@/services';
import ToggleComponent from '@/components/ui-components/ToggleComponent';
import IconButton from '@/components/ui-components/IconButton';
import ButtonSm from '@/components/ui-components/ButtonSm';
import {DangerCallout} from '@/components/ui-components/Callout';
import type {DetectorType} from '@/store/slices/mocap/mocap-slice';
import {isSandboxedInstall} from '@/constants/install-kind';
import {BlenderHandOffSection} from '@/components/blender-hand-off/BlenderHandOffSection';

interface BlenderSectionProps {
    recordingFolderPath: string | null | undefined;
    disabled?: boolean;
    /** When provided, the "Open .blend in Blender" button is disabled unless true. */
    hasBlendFile?: boolean;
    /** Detector identity is retained for callers; Parquet export is tracker-independent. */
    detectorType?: DetectorType;
}

export const BlenderSection: React.FC<BlenderSectionProps> = (props) => {
    // The snap and the Flatpak cannot start Blender: they hand the export to the user (ADR-VM15).
    if (!isSandboxedInstall()) return <BlenderLaunchSection {...props}/>;
    return (
        <div className="mt-2">
            <div className="blender-section-divider" />
            <div className="flex flex-row items-center gap-1 mb-2">
                <span className="icon processmocap-icon icon-size-20" />
                <p className="blender-section-title text sm text-gray">Blender</p>
            </div>
            <BlenderHandOffSection recordingFolderPath={props.recordingFolderPath}/>
        </div>
    );
};

const BlenderLaunchSection: React.FC<BlenderSectionProps> = ({
    recordingFolderPath,
    disabled = false,
    hasBlendFile,
    detectorType,
}) => {
    const blenderSupported = true;

    const {api, isElectron} = useElectronIPC();
    const {
        effectiveBlenderExePath,
        isUsingManualBlenderPath,
        exportToBlenderEnabled,
        autoOpenBlendFile,
        isExporting,
        isDetecting,
        isOpening,
        lastBlendFilePath,
        error,
        redetectBlender,
        setBlenderExePath,
        clearBlenderExePath,
        setExportToBlenderEnabled,
        setAutoOpenBlendFile,
        triggerBlenderExport,
        triggerOpenInBlender,
        clearError,
    } = useBlender();

    const handleSelectBlenderExe = async (): Promise<void> => {
        if (!isElectron || !api) return;
        try {
            const result: string | null = await api.fileSystem.selectExecutableFile.mutate();
            if (result) {
                setBlenderExePath(result);
            }
        } catch (err) {
            console.error('Failed to select Blender executable:', err);
        }
    };

    const handleProcessWithBlender = (): void => {
        if (!recordingFolderPath) return;
        void triggerBlenderExport(recordingFolderPath);
    };

    const handleOpenInBlender = (): void => {
        if (!recordingFolderPath) return;
        void triggerOpenInBlender(recordingFolderPath);
    };

    const canExport =
        blenderSupported &&
        !!recordingFolderPath &&
        !!effectiveBlenderExePath &&
        !isExporting &&
        !disabled;

    const canOpen =
        !!recordingFolderPath &&
        !!effectiveBlenderExePath &&
        !isOpening &&
        !disabled &&
        (hasBlendFile === undefined || hasBlendFile);

    return (
        <div className="mt-2">
            <div className="blender-section-divider" />
            <div className="flex flex-row items-center gap-1 mb-2">
                <span className="icon processmocap-icon icon-size-20" />
                <p className="blender-section-title text sm text-gray">Blender</p>
            </div>

            <div className="flex flex-col gap-2">
                {error && (
                    <DangerCallout onDismiss={clearError}>
                        <p className="text sm">{error}</p>
                    </DangerCallout>
                )}

                <div className="flex flex-col gap-1">
                    <div className="input-with-string">
                        <input
                            className="input-field text md"
                            value={effectiveBlenderExePath ?? ''}
                            onChange={(e) => setBlenderExePath(e.target.value || null)}
                            placeholder={isDetecting ? 'Detecting…' : 'No Blender found — select manually'}
                        />
                        <div className="flex flex-row pos-abs right-4 top-50">
                            {isUsingManualBlenderPath && (
                                <IconButton
                                    icon="clear-icon"
                                    onClick={clearBlenderExePath}
                                    title="Clear manual path (revert to auto-detected)"
                                />
                            )}
                            <IconButton
                                icon="save-icon"
                                onClick={redetectBlender}
                                disabled={isDetecting}
                                title="Re-detect Blender"
                            />
                            <IconButton
                                icon="download-icon"
                                onClick={handleSelectBlenderExe}
                                disabled={!isElectron}
                                title="Select Blender executable"
                            />
                        </div>
                    </div>
                    <p className="text sm text-gray">
                        {isUsingManualBlenderPath
                            ? 'Using manually selected Blender'
                            : effectiveBlenderExePath
                                ? 'Auto-detected Blender'
                                : 'Click the folder icon to browse for blender.exe'}
                    </p>
                </div>

                <div className="settings-layout-stacked"><BlenderPackageSettings/></div>

                <div className="flex flex-col gap-1">
                    <ToggleComponent
                        text="Export to Blender after mocap processing"
                        isToggled={exportToBlenderEnabled && blenderSupported}
                        onToggle={setExportToBlenderEnabled}
                        disabled={!blenderSupported}
                    />
                    <ToggleComponent
                        text="Auto-open .blend file in Blender when done"
                        isToggled={autoOpenBlendFile && blenderSupported}
                        onToggle={setAutoOpenBlendFile}
                        disabled={!blenderSupported || !exportToBlenderEnabled}
                    />
                </div>

                <ButtonSm
                    text={isExporting ? 'Exporting to Blender…' : 'Process Recording with Blender'}
                    buttonType="secondary"
                    className="w-full"
                    onClick={handleProcessWithBlender}
                    disabled={!canExport}
                />

                <ButtonSm
                    text={isOpening ? 'Opening…' : 'Open .blend in Blender'}
                    buttonType="secondary"
                    className="w-full"
                    onClick={handleOpenInBlender}
                    disabled={!canOpen}
                />

                {lastBlendFilePath && (
                    <p className="text sm text-gray font-mono">
                        Last export: {lastBlendFilePath}
                    </p>
                )}
            </div>
        </div>
    );
};
