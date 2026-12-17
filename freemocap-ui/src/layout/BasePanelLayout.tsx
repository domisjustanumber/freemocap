import React, { useCallback, useEffect, useRef, useState } from "react";
import {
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
import { CertificationButton } from "@/certify-app/CertificationDialog";
import { useAppSelector } from "@/store";

// The camera views are the primary content: the sidebar and the console may grow
// to at most these shares of the window, so they can never squeeze the views away.
const SIDEBAR_MAX_PCT = 40;
const CONSOLE_MAX_PCT = 50;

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
          >
            <Panel
              className="left-side-panel p-1 action-container bg-darkgray br-2 border-mid-black border-1"
              ref={leftPanelRef}
              collapsible
              defaultSize={28}
              minSize={10}
              maxSize={SIDEBAR_MAX_PCT}
              collapsedSize={3}
              onCollapse={handlePanelCollapse}
              onExpand={handlePanelExpand}
            >
              <SidePanelContent
                isCollapsed={isCollapsed}
                onToggleCollapse={handleToggleCollapse}
                onOpenWelcome={onOpenWelcome}
              />
            </Panel>
            <PanelResizeHandle className="resizable-component resize-handle-col" />
            <Panel className="right-side-panel" defaultSize={72} minSize={100 - SIDEBAR_MAX_PCT}>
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
