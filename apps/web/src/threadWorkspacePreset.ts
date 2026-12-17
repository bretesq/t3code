import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { isHostPath } from "@t3tools/shared/path";
import * as Schema from "effect/Schema";

import { isRestorablePanelSurface } from "./closedViewStore";
import {
  migratePersistedRightPanelState,
  restoreThreadRightPanel,
  selectThreadPanelOpen,
  selectThreadRightPanelState,
  useRightPanelStore,
  withoutReveal,
  type RightPanelSurface,
} from "./rightPanelStore";
import { MAX_TERMINALS_PER_GROUP } from "./types";
import {
  restoreTerminalDrawer,
  selectThreadTerminalUiState,
  useTerminalUiStateStore,
} from "./terminalUiStateStore";

const Workspace = Schema.Struct({
  isOpen: Schema.Boolean,
  maximized: Schema.Boolean,
  activeSurfaceId: Schema.NullOr(Schema.String),
  detailsOpen: Schema.Boolean,
  tabs: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      activeTerminalId: Schema.optional(Schema.String),
      surface: Schema.optional(Schema.Unknown),
    }),
  ),
  drawer: Schema.Struct({
    open: Schema.Boolean,
    height: Schema.Finite.check(Schema.isGreaterThan(0)),
    groups: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        terminalIds: Schema.Array(Schema.String).check(Schema.isMaxLength(MAX_TERMINALS_PER_GROUP)),
        splitDirection: Schema.optional(Schema.Literals(["vertical", "horizontal"])),
      }),
    ),
    activeTerminalId: Schema.String,
  }),
});
export type ThreadWorkspace = typeof Workspace.Type;
const isWorkspace = Schema.is(Workspace);

// Running sessions belong to the thread. A preset can select one, never recreate one.
function durableSurface(value: unknown): RightPanelSurface | undefined {
  if (!isRestorablePanelSurface(value)) return;
  if (value.kind === "preview" || value.kind === "device") return;
  if (value.kind === "file") {
    const path = value.relativePath;
    if (
      !path ||
      value.attachment ||
      value.id !== `file:${path}` ||
      isHostPath(path) ||
      path.includes("\0") ||
      path.split(/[\\/]/).includes("..")
    )
      return;
    return { id: value.id, kind: "file", relativePath: path, revealLine: null, revealRequestId: 0 };
  }
  return withoutReveal(value);
}

export function readWorkspaces(
  input: unknown,
  keys: readonly string[],
): Record<string, ThreadWorkspace> {
  if (!input || typeof input !== "object") return {};
  const saved = input as Record<string, unknown>;
  return Object.fromEntries(
    keys.flatMap((key) => {
      const workspace = saved[key];
      return isWorkspace(workspace) ? [[key, workspace]] : [];
    }),
  );
}

export function captureWorkspace(ref: ScopedThreadRef): ThreadWorkspace {
  const { byThreadKey, threadPanelVisibilityByThreadKey } = useRightPanelStore.getState();
  const panel = selectThreadRightPanelState(byThreadKey, ref);
  const drawer = selectThreadTerminalUiState(
    useTerminalUiStateStore.getState().terminalUiStateByThreadKey,
    ref,
  );
  return {
    isOpen: panel.isOpen,
    maximized: panel.maximized === true,
    activeSurfaceId: panel.activeSurfaceId,
    detailsOpen: selectThreadPanelOpen(threadPanelVisibilityByThreadKey, ref, "inline"),
    tabs: panel.surfaces.map((surface) =>
      surface.kind === "terminal"
        ? { id: surface.id, activeTerminalId: surface.activeTerminalId }
        : { id: surface.id, surface: durableSurface(surface) },
    ),
    drawer: {
      open: drawer.terminalOpen,
      groups: drawer.terminalGroups,
      height: drawer.terminalHeight,
      activeTerminalId: drawer.activeTerminalId,
    },
  };
}

export function restoreThreadWorkspace(ref: ScopedThreadRef, workspace: ThreadWorkspace) {
  const key = scopedThreadKey(ref);
  const panels = useRightPanelStore.getState();
  const current = selectThreadRightPanelState(panels.byThreadKey, ref);
  const live = new Map<string, RightPanelSurface>(
    current.surfaces.map((surface) => [surface.id, surface]),
  );
  // Keep the current version of each file and append newer tabs, including pending edits.
  const restored = new Map<string, RightPanelSurface>();
  for (const tab of workspace.tabs) {
    const surface = live.get(tab.id) ?? durableSurface(tab.surface);
    if (!surface || surface.id !== tab.id) continue;
    live.delete(tab.id);
    restored.set(
      tab.id,
      surface.kind === "terminal" &&
        tab.activeTerminalId &&
        surface.terminalIds.includes(tab.activeTerminalId)
        ? { ...surface, activeTerminalId: tab.activeTerminalId }
        : surface,
    );
  }
  const surfaces = [...restored.values(), ...live.values()];
  const normalized = migratePersistedRightPanelState({
    byThreadKey: {
      [key]: {
        isOpen: workspace.isOpen,
        activeSurfaceId: workspace.activeSurfaceId,
        surfaces,
      },
    },
  }).byThreadKey[key];
  const { maximized: _maximized, ...rest } = current;
  restoreThreadRightPanel(ref, {
    ...rest,
    ...normalized,
    isOpen: workspace.isOpen,
    ...(workspace.maximized ? { maximized: true } : {}),
  });
  panels.setThreadPanelOpen(ref, "inline", workspace.detailsOpen);
  const { drawer } = workspace;
  restoreTerminalDrawer(ref, {
    terminalOpen: drawer.open,
    terminalHeight: drawer.height,
    activeTerminalId: drawer.activeTerminalId,
    terminalGroups: drawer.groups.map((group) => ({
      id: group.id,
      terminalIds: [...group.terminalIds],
      ...(group.splitDirection ? { splitDirection: group.splitDirection } : {}),
    })),
  });
}
