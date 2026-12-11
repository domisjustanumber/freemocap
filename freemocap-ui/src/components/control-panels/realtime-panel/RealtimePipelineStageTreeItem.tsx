import React, { useState } from "react";
import "../control-panels.css";

interface PipelineStageTreeItemProps {
    itemId: string;
    label: string;
    checked: boolean;
    indeterminate?: boolean;
    onToggle: (newValue: boolean) => void;
    disabled?: boolean;
    disabledReason?: string;
    summaryWhenCollapsed?: string;
    isExpanded?: boolean;
    children?: React.ReactNode;
}

export const RealtimePipelineStageTreeItem: React.FC<PipelineStageTreeItemProps> = ({
    itemId,
    label,
    checked,
    indeterminate = false,
    onToggle,
    disabled = false,
    disabledReason,
    summaryWhenCollapsed,
    children,
}) => {
    const [expanded, setExpanded] = useState(false);

    const handleCheckboxClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (!disabled) onToggle(!(checked || indeterminate));
    };

    const checkboxEl = (
        <input
            type="checkbox"
            checked={checked}
            ref={(el) => { if (el) el.indeterminate = indeterminate; }}
            disabled={disabled}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={handleCheckboxClick}
            onChange={() => {}}
            className="flex-shrink-0 accent-info"
        />
    );

    return (
        <div className="flex flex-col">
            <div
                className="flex flex-row items-center gap-1 p-1"
                
                onClick={() => children && setExpanded(v => !v)}
            >
                {disabled && disabledReason ? (
                    <span title={disabledReason}>{checkboxEl}</span>
                ) : (
                    checkboxEl
                )}
                <p className={`text sm flex-1 ${disabled ? 'text-disabled' : 'text-primary'}`}>
                    {label}
                </p>
                {!expanded && summaryWhenCollapsed && (
                    <span className="chip">{summaryWhenCollapsed}</span>
                )}
                {children && (
                    <span className={`icon icon-size-20 collapse-icon stage-collapse-icon ${expanded ? 'expanded' : ''}`} />
                )}
            </div>
            {expanded && children && (
                <div className="pl-2">{children}</div>
            )}
        </div>
    );
};
