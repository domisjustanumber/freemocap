// src/hooks/useKeyboardShortcuts.ts
import {useEffect} from "react";
import {useAppSelector} from "@/store";
// import { localeToggled } from "@/store/slices/settings";
import {appLocked} from "@/services/server/full-benchmark";

/**
 * Registers global keyboard shortcuts that should be active app-wide.
 *
 *   Ctrl+Shift+L  — toggle between the current locale and the previous one
 */
export function useKeyboardShortcuts(): void {
  // The app's lock (the required start check or a running full benchmark) blocks input behind its dialog, shortcuts included.
  const locked = useAppSelector((state) => appLocked(state.connection.certification));

  useEffect(() => {
    if (locked) return;
    const handleKeyDown = (e: KeyboardEvent): void => {
      // Ignore keystrokes aimed at text inputs
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      // Ctrl+Shift+L (or Cmd+Shift+L on macOS) — toggle language
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        // dispatch(localeToggled());
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [locked]);
}
