import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { useThreadTileStore, tileStartupPath } from "./threadTileStore";

import {
  defaultLayout,
  layoutThreads,
  parseTileLayout,
  removeTile,
  resizeTile,
  splitTile,
  tileGeometry,
} from "./threadTileLayout";

const a = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("thread-a"));
const b = scopeThreadRef(EnvironmentId.make("remote"), a.threadId);
const c = scopeThreadRef(a.environmentId, ThreadId.make("thread-c"));
const d = scopeThreadRef(a.environmentId, ThreadId.make("thread-d"));

it("keeps the selected pane's nested splits and environment identities through restore and close", () => {
  const pair = resizeTile(defaultLayout([a, b])!, "", 60);
  const triple = splitTile(pair, b, "below", c);
  const divider = tileGeometry(triple).dividers.find((item) => item.direction === "below")!;
  const four = splitTile(resizeTile(triple, divider.path, 40), c, "right", d);
  const restored = parseTileLayout(JSON.parse(JSON.stringify(four)))!;
  expect(layoutThreads(restored)).toEqual([a, b, c, d]);
  expect(tileGeometry(restored).panes).toEqual([
    { ref: a, rect: { left: 0, top: 0, width: 60, height: 100 } },
    { ref: b, rect: { left: 60, top: 0, width: 40, height: 40 } },
    { ref: c, rect: { left: 60, top: 40, width: 20, height: 60 } },
    { ref: d, rect: { left: 80, top: 40, width: 20, height: 60 } },
  ]);
  const remaining = removeTile(restored, b)!;
  expect(layoutThreads(remaining)).toEqual([a, c, d]);
  expect(tileGeometry(remaining).panes[2]?.rect).toEqual({
    left: 80,
    top: 0,
    width: 20,
    height: 100,
  });
});

it("rejects duplicate editors, invalid references and oversized or corrupt saved trees", () => {
  const layout = defaultLayout([a, b])!;
  expect(splitTile(layout, b, "right", a)).toBe(layout);
  expect(parseTileLayout({ ...layout, second: { ref: a } })).toBeNull();
  expect(parseTileLayout({ ...layout, first: { ref: { threadId: a.threadId } } })).toBeNull();
  expect(parseTileLayout({ ...layout, split: 100 })).toBeNull();
  const extra = scopeThreadRef(a.environmentId, ThreadId.make("extra"));
  expect(
    parseTileLayout({
      ...layout,
      first: defaultLayout([a, c, d]),
      second: defaultLayout([b, extra]),
    }),
  ).toBeNull();
});

it("resumes the saved pane only on a fresh launch and clears the layout on exit", async () => {
  const store = useThreadTileStore.getState();
  const layout = splitTile(resizeTile(defaultLayout([a, b])!, "", 60), b, "below", c);
  store.setLayout(layout, b);
  const { storage, name } = useThreadTileStore.persist.getOptions();
  const saved = await storage!.getItem(name!);
  store.setThreads([]);
  await storage!.setItem(name!, saved!);
  await useThreadTileStore.persist.rehydrate();
  expect(useThreadTileStore.getState().layout).toEqual(layout);
  expect(tileStartupPath("/", () => null)).toBe("/remote/thread-a");
  expect(tileStartupPath("/", () => "unsent")).toBe("/draft/unsent");
  expect(tileStartupPath("/local/thread-c", () => null)).toBeNull();
  store.activate(d);
  expect(tileStartupPath("/", () => null)).toBeNull();
  store.setThreads([]);
  await useThreadTileStore.persist.rehydrate();
  expect(useThreadTileStore.getState().layout).toBeNull();
});
