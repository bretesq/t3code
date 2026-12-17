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
import {
  registerCommands,
  isInsideKeybindingCapture,
  hasCommandForKeyDown,
} from "../shortcuts/dispatcher";
import { primaryServerKeybindingsAtom } from "../state/server";
import { layoutPanes, moveTileTab, type TileLayout } from "../threadTileLayout";
import { useThreadTileStore } from "../threadTileStore";
import { adjacentTile, tileDividerStep, type TileGeometry } from "./threadTileNavigation";
import { useStableCallback } from "./useStableCallback";

const shortcuts = {
  right: parseKeybindingShortcut("mod+\\"),
  below: parseKeybindingShortcut("mod+shift+\\"),
  previous: parseKeybindingShortcut("mod+alt+["),
  next: parseKeybindingShortcut("mod+alt+]"),
  previousTab: parseKeybindingShortcut("mod+alt+shift+["),
  nextTab: parseKeybindingShortcut("mod+alt+shift+]"),
};

const actions = Object.keys(shortcuts) as (keyof typeof shortcuts)[];
const directions = (
  [
    ["left", "h"],
    ["down", "j"],
    ["up", "k"],
    ["right", "l"],
  ] as const
).map(([direction, key]) => ({
  direction,
  focus: parseKeybindingShortcut("mod+alt+arrow" + direction),
  move: parseKeybindingShortcut("mod+alt+shift+arrow" + direction),
  resize: parseKeybindingShortcut("mod+alt+shift+" + key),
}));

function matchShortcut(matcher: ReturnType<typeof createKeybindingShortcutMatcher>) {
  for (const action of actions) {
    const shortcut = shortcuts[action];
    if (shortcut && matcher.matches(shortcut)) return action;
  }
  for (const entry of directions) {
    for (const kind of ["focus", "move", "resize"] as const) {
      const shortcut = entry[kind];
      if (shortcut && matcher.matches(shortcut)) return { kind, direction: entry.direction };
    }
  }
}

export function threadTileShortcutLabel(action: keyof typeof shortcuts) {
  const shortcut = shortcuts[action];
  return shortcut ? formatShortcutLabel(shortcut) : "";
}

export function useThreadTileShortcuts({
  enabled,
  active,
  layout,
  geometry,
  maximized,
  resize,
  activate,
}: {
  enabled: boolean;
  active: ScopedThreadRef | null;
  layout: TileLayout | null;
  geometry: TileGeometry | null;
  maximized: boolean;
  resize: (path: string, split: number) => void;
  activate: (ref: ScopedThreadRef) => void;
}) {
  const view = useOwnerWindow();
  const composer = useComposerHandleContext();
  const pendingFocus = useRef<string | null>(null);
  const activeKey = active && scopedThreadKey(active);
  const focus = (target: ScopedThreadRef) => {
    pendingFocus.current = scopedThreadKey(target);
    activate(target);
  };
  const cycle = (threads: readonly ScopedThreadRef[] | undefined, previous: boolean) => {
    if (!enabled || !threads || threads.length < 2) return false;
    const index = threads.findIndex((ref) => scopedThreadKey(ref) === activeKey);
    if (index === -1) return false;
    const offset = previous ? -1 : 1;
    const target = threads[(index + offset + threads.length) % threads.length];
    if (!target) return false;
    focus(target);
    return true;
  };
  const switchPane = (direction: "previous" | "next") =>
    cycle(
      geometry?.panes.map(({ ref }) => ref),
      direction === "previous",
    );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the shared composer handle switches owners when the new route commits
  useLayoutEffect(() => {
    if (!enabled || !layout) {
      pendingFocus.current = null;
      return;
    }
    if (!activeKey || pendingFocus.current !== activeKey) return;
    pendingFocus.current = null;
    composer?.current?.focusAtEnd();
  }, [activeKey, composer, enabled, layout]);

  const onKeyDown = useStableCallback((event: KeyboardEvent) => {
    if (
      !active ||
      !activeKey ||
      !(event.ctrlKey || event.metaKey) ||
      event.isComposing ||
      event.keyCode === 229
    )
      return false;
    const matcher = createKeybindingShortcutMatcher(
      event,
      view.navigator.platform,
      getKeyboardLayoutMap(),
    );
    const action = matchShortcut(matcher);
    const doc = view.document;
    if (
      !action ||
      (event.repeat && (typeof action === "string" || action.kind !== "resize")) ||
      isInsideKeybindingCapture(event.target) ||
      isCommandPaletteOpen() ||
      isTerminalFocused(doc) ||
      doc.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) ||
      hasCommandForKeyDown(event) ||
      resolveShortcutCommand(event, appAtomRegistry.get(primaryServerKeybindingsAtom))
    )
      return false;
    if (action === "right" || action === "below") {
      const trigger = doc.querySelector<HTMLButtonElement>(
        `[data-thread-split="${action}"][data-split-source="${CSS.escape(activeKey)}"]`,
      );
      if (!trigger || trigger.disabled || trigger.closest("[inert]")) return false;
      trigger.click();
    } else if (action === "previous" || action === "next") {
      if (!switchPane(action)) return false;
    } else if (action === "previousTab" || action === "nextTab") {
      const pane = layoutPanes(layout).find(({ ref }) => scopedThreadKey(ref) === activeKey);
      if (!cycle(pane?.tabs, action === "previousTab")) return false;
    } else {
      if (!layout || !geometry) return false;
      if (action.kind === "resize") {
        if (maximized) return false;
        const step = tileDividerStep(geometry, active, action.direction);
        if (!step) return false;
        resize(step.path, step.split);
      } else {
        const target = adjacentTile(geometry.panes, active, action.direction);
        if (!target) return false;
        if (action.kind === "move") {
          pendingFocus.current = activeKey;
          useThreadTileStore
            .getState()
            .setLayout(moveTileTab(layout, active, target), active, maximized);
        } else focus(target);
      }
    }
    event.preventDefault();
    return true;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scope the window shortcut listener to the foreground tile workspace
  useEffect(() => {
    if (enabled) return registerCommands({}, { view, onKeyDown });
  }, [enabled, onKeyDown, view]);
  return switchPane;
}
