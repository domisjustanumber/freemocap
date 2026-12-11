import React from "react";
import IconButton from "@/components/ui-components/IconButton";
import "../control-panels.css";

interface RecordingHeaderButtonProps {
    isRecording: boolean;
    isPending: boolean;
    disabled: boolean;
    onClick: () => void;
}

export const RecordingHeaderButton: React.FC<RecordingHeaderButtonProps> = ({
    isRecording,
    isPending,
    disabled,
    onClick,
}) => {
    const handleClick = (e: React.MouseEvent): void => {
        e.stopPropagation();
        onClick();
    };

    return (
        <IconButton
            icon={isPending ? "loader-icon" : isRecording ? "stop-icon" : "record-icon"}
            className={`icon-size-25 p-1 recording-header-button ${isRecording ? 'recording' : ''}`}
            onClick={handleClick}
            disabled={disabled || isPending}
            title={isRecording ? "Stop Recording" : "Start Recording"}
        />
    );
};
