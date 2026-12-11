import React, {useEffect, useState} from 'react';
import {RecordingControlsSection} from "@/components/control-panels/recording-info-panel/RecordingControlsTreeSection";
import {getTimestampString} from "@/store/slices/recording/getTimestampString";
import SubactionHeader from '@/components/ui-components/SubactionHeader';
import TextSelector from '@/components/ui-components/TextSelector';
import {useAppDispatch} from '@/store';
import {recordingDirectoryChanged} from '@/store/slices/recording/recording-slice';
import {useElectronIPC} from '@/services';
import IconButton from '@/components/ui-components/IconButton';
import ButtonSm from '@/components/ui-components/ButtonSm';
import Callout from '@/components/ui-components/Callout';

/** The parent of `folder`, with its separators kept; null for a folder with no parent. */
export function parentFolder(folder: string): string | null {
    const trimmed = folder.replace(/[\\/]+$/, '');
    const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
    if (cut <= 0) return null;
    const parent = trimmed.slice(0, cut);
    return parent.endsWith(':') ? trimmed.slice(0, cut + 1) : parent; // "C:" alone is not the drive root
}

/** The parent of `folder` when `folder` is itself a recording, else null. The sign of a recording is the one of
 *  `validateMocapDirectory`: video files in the folder or in its `synchronized_videos`. `isTakeFolder` of the player
 *  cannot do this check: the take bridge refuses a saved folder that was not picked in this run. */
export async function parentIfRecording(folder: string, validate: (folder: string) => Promise<{hasVideos: boolean}>): Promise<string | null> {
    return folder !== '' && (await validate(folder)).hasVideos ? parentFolder(folder) : null;
}

/** The warning of the picker for a recording folder that is itself a recording. It does not block. */
export const RecordingFolderWarning: React.FC<{parent: string; onUseParent: () => void}> = ({parent, onUseParent}) => (
    <Callout tone="warning"
             action={<ButtonSm text="Use the parent folder" buttonType="secondary" onClick={onUseParent}/>}>
        <p className="text sm text-wrap">
            {`This folder is itself a recording, so new recordings go inside it. Use its parent folder: ${parent}`}
        </p>
    </Callout>
);

interface RecordingPathTreeItemProps {
    recordingDirectory: string;
    countdown: number | null;
    recordingTag: string;
    useTimestamp: boolean;
    baseName: string;
    useIncrement: boolean;
    currentIncrement: number;
    createSubfolder: boolean;
    customSubfolderName: string;
    isRecording: boolean;
    onTagChange: (value: string) => void;
    onNameChange: (value: string) => void;
    onUseTimestampChange: (value: boolean) => void;
    onBaseNameChange: (value: string) => void;
    onUseIncrementChange: (value: boolean) => void;
    onIncrementChange: (value: number) => void;
    onCreateSubfolderChange: (value: boolean) => void;
    onCustomSubfolderNameChange: (value: string) => void;
}

export const RecordingPathTreeItem: React.FC<RecordingPathTreeItemProps> = ({
    recordingDirectory,
    countdown,
    recordingTag,
    useTimestamp,
    baseName,
    useIncrement,
    currentIncrement,
    createSubfolder,
    customSubfolderName,
    isRecording,
    onTagChange,
    onNameChange,
    onUseTimestampChange,
    onBaseNameChange,
    onUseIncrementChange,
    onIncrementChange,
    onCreateSubfolderChange,
    onCustomSubfolderNameChange,
}) => {
    const dispatch = useAppDispatch();
    const {api, isElectron} = useElectronIPC();
    const [previewTimestamp, setPreviewTimestamp] = useState<string>(() => getTimestampString());
    const [suggestedParent, setSuggestedParent] = useState<string | null>(null);

    // a picked folder and the saved folder at start get the same check
    useEffect(() => {
        setSuggestedParent(null);
        if (!isElectron || !api) return;
        let current = true;
        parentIfRecording(recordingDirectory, directoryPath => api.fileSystem.validateMocapDirectory.query({directoryPath}))
            .then(parent => {if (current) setSuggestedParent(parent);}, error => console.error('Failed to check the recording folder:', error));
        return () => {current = false;};
    }, [api, isElectron, recordingDirectory]);

    useEffect(() => {
        if (isRecording) return;
        const id = setInterval(() => setPreviewTimestamp(getTimestampString()), 1000);
        return () => clearInterval(id);
    }, [isRecording]);

    const handleSelectDirectory = async (): Promise<void> => {
        if (!isElectron || !api) return;
        try {
            const result: string | null = await api.fileSystem.selectDirectory.mutate({
                defaultPath: recordingDirectory || undefined,
            });
            if (result) dispatch(recordingDirectoryChanged(result));
        } catch (error) {
            console.error('Failed to select directory:', error);
        }
    };

    const nameParts: string[] = [];
    if (useTimestamp) nameParts.push(previewTimestamp);
    else nameParts.push(baseName);
    if (recordingTag) nameParts.push(recordingTag);
    const recordingName = nameParts.join("_");

    return (
        <div className="file-directory-settings-item flex flex-col gap-1" onKeyDown={(e) => e.stopPropagation()}>
            <SubactionHeader text="Recording Folder" />

            {/* Base folder row */}
            <div className="flex items-center gap-1">
                <button
                    className="select-path button sm bg-middark br-1 border-1 border-black flex items-center gap-1 text-left flex-1"
                    onClick={handleSelectDirectory}
                    title="Click to select recording folder"
                    disabled={!isElectron}
                >
                    <span className="icon subfolder-icon icon-size-20" />
                    <p className="recording-path-preview flex text-wrap flex-1 text md">
                        {recordingDirectory}
                    </p>
                </button>

                <IconButton
                    icon="addsubfolder-icon"
                    className={`icon-size-25 ${createSubfolder ? 'invisible' : ''}`}
                    onClick={() => {
                        onCreateSubfolderChange(true);
                        onCustomSubfolderNameChange('NewSubfolder');
                    }}
                    title="Add subfolder"
                />
            </div>

            {suggestedParent && (
                <RecordingFolderWarning parent={suggestedParent} onUseParent={() => dispatch(recordingDirectoryChanged(suggestedParent))}/>
            )}

            {/* Subfolder row */}
            {createSubfolder && (
                <div className="flex items-center gap-1 pl-2">
                    <span className="icon icon-size-20 subcat-icon" />
                    <TextSelector
                        value={customSubfolderName}
                        onChange={onCustomSubfolderNameChange}
                        placeholder="subfolder name"
                        popupClassName="directory-input-popup"
                    />
                    <IconButton
                        icon="minus-icon"
                        onClick={() => {
                            onCreateSubfolderChange(false);
                            onCustomSubfolderNameChange('');
                        }}
                        title="Remove subfolder"
                    />
                </div>
            )}

            {countdown !== null && (
                <p className="recording-countdown">{`Starting in ${countdown}...`}</p>
            )}

            <RecordingControlsSection
                recordingName={recordingName}
                recordingTag={recordingTag}
                useTimestamp={useTimestamp}
                baseName={baseName}
                useIncrement={useIncrement}
                currentIncrement={currentIncrement}
                isRecording={isRecording}
                onTagChange={onTagChange}
                onNameChange={onNameChange}
                onUseTimestampChange={onUseTimestampChange}
                onBaseNameChange={onBaseNameChange}
                onUseIncrementChange={onUseIncrementChange}
                onIncrementChange={onIncrementChange}
            />
        </div>
    );
};
