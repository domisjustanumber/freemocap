// The left panel has a width in px, but react-resizable-panels 3 takes only a percent of its group.
export const SIDEBAR_DEFAULT_PX = 360;
export const SIDEBAR_MIN_PX = 280;
export const SIDEBAR_MAX_PX = 520;
// In a narrow window the camera views keep at least 40% of the width.
export const SIDEBAR_CAP_PCT = 60;

export const sidebarPct = (px: number, groupPx: number): number =>
    groupPx > 0 ? Math.min(SIDEBAR_CAP_PCT, px / groupPx * 100) : SIDEBAR_CAP_PCT;
