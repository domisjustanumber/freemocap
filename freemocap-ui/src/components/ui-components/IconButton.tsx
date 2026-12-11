import React from "react";
import Tooltip from './Tooltip';
import clsx from "clsx";
import { TooltipPosition } from "./ui-component-types";

interface IconButtonProps {
  icon: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onMouseDown?: (e: React.MouseEvent) => void;
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
  className?: string;
  iconSize?: string;
  style?: React.CSSProperties;
  iconStyle?: React.CSSProperties;
  tooltip?: boolean;
  tooltipText?: string;
  tooltipPosition?: TooltipPosition;
  tooltipPortal?: boolean;
}

const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(({
  icon,
  onClick = () => {},
  onMouseDown,
  disabled = false,
  title,
  ariaLabel,
  className = "icon-size-25",
  iconSize = "icon-size-20",
  style,
  iconStyle,
  tooltip = false,
  tooltipText = "",
  tooltipPosition = "pos-bottom",
  tooltipPortal = false,
}, ref) => {
  const iconEl = <span className={clsx("icon", icon, iconSize)} style={iconStyle} />;

  const tooltipEl = tooltip && tooltipText && (
    <Tooltip text={tooltipText} position={tooltipPosition} />
  );

  if (disabled && tooltip && tooltipText) {
    return (
      <div
        className="tooltip-wrapper icon-button pos-rel flex-inline is-disabled"
        title={tooltipPortal ? undefined : title}
        tabIndex={0}
      >
        <button
          aria-label={ariaLabel}
      ref={ref}
          disabled
          onMouseDown={onMouseDown}
          className={clsx("button icon-button icon-size-25 pos-rel br-1", className)}
          style={style}
        >
          {iconEl}
        </button>
        {tooltipEl}
      </div>
    );
  }

  return (
    <button
      aria-label={ariaLabel}
      ref={ref}
      onClick={onClick}
      onMouseDown={onMouseDown}
      disabled={disabled}
      title={tooltipPortal ? undefined : title}
      className={clsx("button icon-button pos-rel br-1", className)}
      style={style}
    >
      {iconEl}
      {tooltipEl}
    </button>
  );
});

IconButton.displayName = "IconButton";

export default IconButton;

