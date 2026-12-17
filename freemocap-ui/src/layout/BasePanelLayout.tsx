import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  getPanelGroupElement,
  ImperativePanelHandle,
  Panel,
  PanelGroup,
  PanelResizeHandle,
} from "react-resizable-panels";
import { SidePanelContent } from "@/layout/content/SidePanelContent";
import BottomPanelContent from "@/layout/content/BottomPanelContent";
import { useMenuActions } from "@/hooks/useMenuActions";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { RecordingCompleteDialog } from "@/components/control-panels/recording-info-panel/RecordingCompleteDialog";
import { MissingCalibrationDialog } from "@/components/control-panels/recording-info-panel/MissingCalibrationDialog";
import { OperationErrorBanner } from "@/components/common/OperationErrorBanner";
import { OperationNotices } from "@/components/common/OperationNotices";
import { MainNavTabs } from "@/components/ui-components/MainNavTabs";
import { CertificationButton } from "@skellycam/certify";
import { useAppSelector } from "@/store";
import { SIDEBAR_DEFAULT_PX, SIDEBAR_MAX_PX, SIDEBAR_MIN_PX, sidebarPct } from "@/layout/sidebar-width";

// The camera views are the primary content: the console may grow to at most this share of the window,
// and the sidebar to at most SIDEBAR_CAP_PCT, so they can never squeeze the views away.
const CONSOLE_MAX_PCT = 50;
const HORIZONTAL_GROUP_ID = "main-horizontal-panels";

export const BasePanelLayout = ({
  children,
  onOpenWelcome,
}: {
  children?: React.ReactNode;
  onOpenWelcome?: () => void;
}) => {
  const leftPanelRef = useRef<ImperativePanelHandle>(null);
  const bottomPanelRef = useRef<ImperativePanelHandle>(null);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isBottomCollapsed, setIsBottomCollapsed] = useState(true);
  // The sidebar keeps a width in px on each window width; only a drag changes it, and it is not saved.
  const [{ sharedPx, edgePx }, setGroup] = useState({ sharedPx: window.innerWidth, edgePx: 0 });
  const pctOf = (px: number) => sidebarPct(px - edgePx, sharedPx);
  const sidebarPxRef = useRef(SIDEBAR_DEFAULT_PX);
  const draggingRef = useRef(false);

  useEffect(() => {
    const group = getPanelGroupElement(HORIZONTAL_GROUP_ID);
    const sidebar = group?.querySelector(":scope > .left-side-panel");
    if (!group || !sidebar) return;
    // The panels have flex-basis 0, so the library shares out the group width without the resize handle and without
    // the padding and border of the sidebar; the sidebar is its share plus that padding and border.
    const handle = group.querySelector(":scope > .resize-handle-col");
    const observer = new ResizeObserver(([entry]) => {
      const style = getComputedStyle(sidebar);
      const edge = [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth]
        .reduce((sum, value) => sum + parseFloat(value), 0);
      setGroup({ sharedPx: entry.contentRect.width - (handle?.getBoundingClientRect().width ?? 0) - edge, edgePx: edge });
    });
    observer.observe(group);
    return () => observer.disconnect();
  }, []);

  // The library keeps percents: after a change of the group width or an expand, set the px width again.
  useLayoutEffect(() => {
    const panel = leftPanelRef.current;
    if (panel && !panel.isCollapsed()) panel.resize(sidebarPct(sidebarPxRef.current - edgePx, sharedPx));
  }, [sharedPx, edgePx, isCollapsed]);

  // shortcut: only a pointer drag records the width; a keyboard resize lasts until the next window resize.
  const handleSidebarResize = useCallback((pct: number) => {
    if (draggingRef.current) sidebarPxRef.current = pct / 100 * sharedPx + edgePx;
  }, [sharedPx, edgePx]);
  const handleSidebarDragging = useCallback((dragging: boolean) => { draggingRef.current = dragging; }, []);

  useEffect(() => {
    bottomPanelRef.current?.collapse();
  }, []);

  const handleToggleCollapse = useCallback(() => {
    const panel = leftPanelRef.current;
    if (!panel) return;
    if (panel.isCollapsed()) {
      panel.expand();
    } else {
      panel.collapse();
    }
  }, []);

  const handlePanelCollapse = useCallback(() => setIsCollapsed(true), []);
  const handlePanelExpand = useCallback(() => setIsCollapsed(false), []);
  const handleBottomPanelCollapse = useCallback(
    () => setIsBottomCollapsed(true),
    [],
  );
  const handleBottomPanelExpand = useCallback(
    () => setIsBottomCollapsed(false),
    [],
  );

  // Decision 14: while the start check is needed, everything but the server connection, the log terminal and the
  // Certification dialog is greyed out and inert.
  const startRequired = useAppSelector((state) => state.connection.certification?.start_required === true);

  useMenuActions({ onToggleSidebar: handleToggleCollapse });
  useKeyboardShortcuts();

  return (
    <div className="main-app-container app-viewport flex flex-col">
      <PanelGroup className="app-container flex-1" direction="vertical">
        {/* Top section (horizontal panels) */}
        <Panel className="app-container-inner" defaultSize={87} minSize={100 - CONSOLE_MAX_PCT}>
          <PanelGroup
            className="pos-rel app-container-sub dir-ltr pr-1 pl-1 pt-1 pb-0"
            direction="horizontal"
            id={HORIZONTAL_GROUP_ID}
          >
            <Panel
              className="left-side-panel min-w-0 p-1 action-container bg-darkgray br-2 border-mid-black border-1"
              ref={leftPanelRef}
              collapsible
              defaultSize={pctOf(SIDEBAR_DEFAULT_PX)}
              minSize={pctOf(SIDEBAR_MIN_PX)}
              maxSize={pctOf(SIDEBAR_MAX_PX)}
              collapsedSize={3}
              onCollapse={handlePanelCollapse}
              onExpand={handlePanelExpand}
              onResize={handleSidebarResize}
            >
              <SidePanelContent
                isCollapsed={isCollapsed}
                onToggleCollapse={handleToggleCollapse}
                onOpenWelcome={onOpenWelcome}
              />
            </Panel>
            <PanelResizeHandle className="resizable-component resize-handle-col" onDragging={handleSidebarDragging} />
            <Panel className="right-side-panel" defaultSize={100 - pctOf(SIDEBAR_DEFAULT_PX)}
                   minSize={100 - pctOf(SIDEBAR_MAX_PX)}>
              <div className={`flex flex-col h-full pos-rel bg-darkgray br-2 ${startRequired ? "is-disabled" : ""}`}
                   inert={startRequired}>
                <div className="pos-abs top-0 left-0 flex items-center">
                  <MainNavTabs />
                  <CertificationButton />
                </div>
                <div className="flex-1 min-h-0 mt-45 flex flex-col pos-rel">
                  <div className="flex-1 min-h-0">{children}</div>
                  {/* Over the bottom of the page, so that a message moves nothing. Not at the top: the action bar of the
                      page (Real-time processing) is there, and a message must not take its clicks. */}
                  <div className="message-stack flex flex-col gap-1">
                    <OperationNotices />
                    <OperationErrorBanner />
                  </div>
                </div>
              </div>
              <RecordingCompleteDialog />
              <MissingCalibrationDialog onSetUpCalibration={() => leftPanelRef.current?.expand()} />
            </Panel>
          </PanelGroup>
        </Panel>

        <PanelResizeHandle className="resizable-component resize-handle-row" />

        <Panel
          className="console-area pr-1 pl-1 pb-1"
          ref={bottomPanelRef}
          collapsible
          defaultSize={13}
          minSize={10}
          maxSize={CONSOLE_MAX_PCT}
          collapsedSize={4}
          onCollapse={handleBottomPanelCollapse}
          onExpand={handleBottomPanelExpand}
        >
          <BottomPanelContent isCollapsed={isBottomCollapsed} onExpand={() => bottomPanelRef.current?.expand()} />
        </Panel>
      </PanelGroup>
    </div>
  );
};
