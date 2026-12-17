import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import {
  selectThreadRightPanelState,
  selectThreadPanelOpen,
  useRightPanelStore,
} from "./rightPanelStore";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "./terminalUiStateStore";
import {
  restoreThreadLayout,
  restoreWorkspacePreset,
  useThreadLayoutLibrary,
} from "./threadLayoutLibrary";
import { defaultLayout, resizeTile, splitTile } from "./threadTileLayout";

const local = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("main"));
const remote = scopeThreadRef(EnvironmentId.make("remote"), local.threadId);
const draft = scopeThreadRef(local.environmentId, ThreadId.make("draft"));

it("restores only valid named layouts and never overwrites the active snapshot when pruning unavailable threads", async () => {
  const { save, remove } = useThreadLayoutLibrary.getState();
  const pair = resizeTile(defaultLayout([local, remote])!, "", 60);
  const triple = splitTile(pair, remote, "below", draft);
  save("Review", pair, local);
  save("  REVIEW  ", triple, remote);
  const { storage, name } = useThreadLayoutLibrary.persist.getOptions();
  const persisted = (await storage!.getItem(name!))!;
  remove("REVIEW");
  expect(useThreadLayoutLibrary.getState().entries).toEqual([]);
  await storage!.setItem(name!, persisted);
  await useThreadLayoutLibrary.persist.rehydrate();
  const hydrated = useThreadLayoutLibrary.getState().entries;
  await storage!.setItem(name!, {
    ...persisted,
    state: {
      entries: [
        ...hydrated,
        { name: "review", layout: pair },
        { name: "Broken", layout: { ...triple, split: -1 } },
        { name: "Single", layout: { ref: draft } },
        {
          name: "Tabs",
          layout: { ref: local, tabs: [local, draft] },
          workspaces: { [scopedThreadKey(local)]: { tabs: null } },
        },
        null,
      ],
    },
  });
  await useThreadLayoutLibrary.persist.rehydrate();
  const { entries } = useThreadLayoutLibrary.getState();
  expect(entries.map(({ name }) => name)).toEqual(["REVIEW", "Tabs"]);
  expect(entries[1]?.workspaces).toEqual({});
  expect(restoreThreadLayout(entries[1]!, () => true)?.layout).toEqual({
    ref: local,
    tabs: [local, draft],
  });
  remove("Tabs");
  const saved = entries[0]!;
  expect(restoreThreadLayout(saved, (ref) => ref.environmentId === local.environmentId)).toEqual({
    layout: resizeTile(defaultLayout([local, draft])!, "", 60),
    active: local,
  });
  expect(restoreThreadLayout(saved, (ref) => ref.threadId === draft.threadId)).toBeNull();
  expect(restoreThreadLayout(saved, () => true)).toEqual({ layout: triple, active: remote });
  remove("REVIEW");
});

it("restores the selected workspace without losing new file tabs or resurrecting closed terminals", async () => {
  const panels = useRightPanelStore.getState();
  const terminals = useTerminalUiStateStore.getState();
  using _reset = {
    [Symbol.dispose]: () => {
      useRightPanelStore.setState(panels, true);
      useTerminalUiStateStore.setState(terminals, true);
      useThreadLayoutLibrary.getState().remove("Workspace");
    },
  };
  panels.openTerminal(local, "closed");
  panels.openTerminal(local, "panel");
  panels.splitTerminal(local, "terminal:panel", "panel-2");
  panels.openFile(local, "src/main.ts");
  panels.setThreadPanelOpen(local, "inline", false);
  panels.open(remote, "diff");
  terminals.newTerminal(local, "saved");
  terminals.splitTerminalVertical(local, "split");
  terminals.setTerminalHeight(local, 404);
  const tree = defaultLayout([local, remote, draft])!;
  useThreadLayoutLibrary.getState().save("Workspace", tree, local);
  await useThreadLayoutLibrary.persist.rehydrate();
  const entry = useThreadLayoutLibrary.getState().entries[0]!;
  panels.closeSurface(local, "file:src/main.ts");
  panels.closeSurface(local, "terminal:closed");
  panels.activateTerminal(local, "terminal:panel", "panel");
  panels.setThreadPanelOpen(local, "inline", true);
  panels.openFile(local, "unsaved.ts");
  panels.close(local);
  panels.close(remote);
  terminals.newTerminal(local, "split");
  terminals.newTerminal(local, "other");
  terminals.setTerminalHeight(local, 300);
  terminals.setTerminalOpen(local, false);
  const restored = restoreThreadLayout(entry, (ref) => ref.environmentId !== remote.environmentId)!;
  restoreWorkspacePreset(entry, restored.layout);
  const { byThreadKey, threadPanelVisibilityByThreadKey } = useRightPanelStore.getState();
  const actual = selectThreadRightPanelState(byThreadKey, local);
  expect(actual.isOpen).toBe(true);
  expect(actual.activeSurfaceId).toBe("file:src/main.ts");
  expect(actual.surfaces.map((surface) => surface.id)).toEqual([
    "terminal:panel",
    "file:src/main.ts",
    "file:unsaved.ts",
  ]);
  expect(actual.surfaces[0]).toMatchObject({ activeTerminalId: "panel-2" });
  expect(selectThreadPanelOpen(threadPanelVisibilityByThreadKey, local, "inline")).toBe(false);
  expect(selectThreadRightPanelState(byThreadKey, remote).isOpen).toBe(false);
  const drawer = () =>
    selectThreadTerminalUiState(
      useTerminalUiStateStore.getState().terminalUiStateByThreadKey,
      local,
    );
  expect(drawer()).toMatchObject({
    terminalOpen: true,
    terminalHeight: 404,
    terminalIds: ["saved", "split", "other"],
    activeTerminalId: "split",
    terminalGroups: [
      { terminalIds: ["saved", "split"], splitDirection: "vertical" },
      { terminalIds: ["other"] },
    ],
  });
  terminals.clearTerminalUiState(local);
  restoreWorkspacePreset(entry, restored.layout);
  expect(drawer().terminalIds).toEqual([]);
});
