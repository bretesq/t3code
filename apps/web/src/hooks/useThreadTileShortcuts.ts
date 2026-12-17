import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import {
  createKeybindingShortcutMatcher,
  parseKeybindingShortcut,
} from "@t3tools/shared/keybindings";
import { useEffect, useLayoutEffect, useRef } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "../components/chat/composerFocusRedirect";
import { useComposerHandleContext } from "../composerHandleContext";
import { formatShortcutLabel, resolveShortcutCommand } from "../keybindings";
import { getKeyboardLayoutMap } from "../keyboardLayout";
import { useOwnerWindow } from "../lib/ownerWindow";
import { isTerminalFocused } from "../lib/terminalFocus";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { registerCommands, isInsideKeybindingCapture } from "../shortcuts/dispatcher";
import { primaryServerKeybindingsAtom } from "../state/server";
import { useStableCallback } from "./useStableCallback";

const shortcuts = {
  right: parseKeybindingShortcut("mod+\\"),
  below: parseKeybindingShortcut("mod+shift+\\"),
  previous: parseKeybindingShortcut("mod+alt+["),
  next: parseKeybindingShortcut("mod+alt+]"),
};

export function threadTileShortcutLabel(action: keyof typeof shortcuts) {
  const shortcut = shortcuts[action];
  return shortcut ? formatShortcutLabel(shortcut) : "";
}

export function useThreadTileShortcuts({
  enabled,
  active,
  threads,
  activate,
}: {
  enabled: boolean;
  active: ScopedThreadRef | null;
  threads: readonly ScopedThreadRef[];
  activate: (ref: ScopedThreadRef) => void;
}) {
  const view = useOwnerWindow();
  const composer = useComposerHandleContext();
  const pendingFocus = useRef<string | null>(null);
  const activeKey = active && scopedThreadKey(active);
  const switchPane = (direction: "previous" | "next") => {
    if (!enabled || threads.length < 2) return false;
    const index = threads.findIndex((ref) => scopedThreadKey(ref) === activeKey);
    if (index === -1) return false;
    const offset = direction === "previous" ? -1 : 1;
    const target = threads[(index + offset + threads.length) % threads.length];
    if (!target) return false;
    pendingFocus.current = scopedThreadKey(target);
    activate(target);
    return true;
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the shared composer handle switches owners when the new route commits
  useLayoutEffect(() => {
    if (enabled && activeKey && pendingFocus.current === activeKey) composer?.current?.focusAtEnd();
    pendingFocus.current = null;
  }, [activeKey, composer, enabled]);

  const onKeyDown = useStableCallback((event: KeyboardEvent) => {
    if (
      !activeKey ||
      !(event.ctrlKey || event.metaKey) ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.repeat
    )
      return false;
    const matcher = createKeybindingShortcutMatcher(
      event,
      view.navigator.platform,
      getKeyboardLayoutMap(),
    );
    const action = (["right", "below", "previous", "next"] as const).find((key) => {
      const shortcut = shortcuts[key];
      return shortcut && matcher.matches(shortcut);
    });
    const doc = view.document;
    if (
      !action ||
      isInsideKeybindingCapture(event.target) ||
      isCommandPaletteOpen() ||
      isTerminalFocused(doc) ||
      doc.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) ||
      resolveShortcutCommand(event, appAtomRegistry.get(primaryServerKeybindingsAtom))
    )
      return false;
    if (action === "right" || action === "below") {
      const trigger = doc.querySelector<HTMLButtonElement>(
        `[data-thread-split="${action}"][data-split-source="${CSS.escape(activeKey)}"]`,
      );
      if (!trigger || trigger.disabled || trigger.closest("[inert]")) return false;
      trigger.click();
    } else if (!switchPane(action)) return false;
    event.preventDefault();
    return true;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scope the window shortcut listener to the foreground tile workspace
  useEffect(() => {
    if (enabled) return registerCommands({}, { view, onKeyDown });
  }, [enabled, onKeyDown, view]);
  return switchPane;
}
