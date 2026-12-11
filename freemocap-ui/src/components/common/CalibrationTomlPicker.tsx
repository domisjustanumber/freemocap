import React from "react";
import IconButton from "@/components/ui-components/IconButton";
import ButtonSm from "@/components/ui-components/ButtonSm";
import "./recording-panels.css";


interface CalibrationTomlPickerProps {
    tomlPath: string | null;
    onSelect: () => void;
    onClear: () => void;
    disabled?: boolean;
}


export const CalibrationTomlPicker: React.FC<CalibrationTomlPickerProps> = ({
    tomlPath,
    onSelect,
    onClear,
    disabled = false,
}) => {
    return (
        <div className="calibration-toml-picker flex flex-row items-center gap-1 p-1 br-1 border-1 border-mid-black">
            <span className={`icon icon-size-20 ${tomlPath ? 'upToDate-icon' : 'warning-icon'}`} />

            <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
                {tomlPath ? (
                    <>
                        <span className="tag text sm">Selected calibration</span>
                        <span
                            className="text sm font-mono text-success truncate"
                            title={tomlPath}
                        >
                            {tomlPath}
                        </span>
                    </>
                ) : (
                    <span className="text sm text-gray">No calibration selected</span>
                )}
            </div>

            {tomlPath && (
                <IconButton
                    icon="cancelcalibrate-icon"
                    onClick={onClear}
                    disabled={disabled}
                    title="Clear calibration"
                />
            )}

            <ButtonSm
                text="Browse"
                iconClass="load-icon"
                buttonType="secondary"
                textColor="text-white"
                onClick={onSelect}
                disabled={disabled}
            />
        </div>
    );
};
