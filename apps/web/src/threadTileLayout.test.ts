import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { useThreadTileStore, tileStartupPath } from "./threadTileStore";

import {
  addTileTab,
  arrangeTiles,
  collapseTile,
  snapTileSplit,
  defaultLayout,
  dropThreadOnTile,
  layoutPanes,
  layoutThreads,
  parseTileLayout,
  removePane,
  removeTile,
  resizeTile,
  selectTileTab,
  splitTile,
  tileTabs,
  tileCanvasGeometry,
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

it("swaps a tiled thread or replaces just the drop target without changing split ratios", () => {
  const layout = splitTile(resizeTile(defaultLayout([a, b])!, "", 63), b, "below", c);
  const swapped = dropThreadOnTile(layout, c, a);
  expect(layoutThreads(swapped)).toEqual([c, b, a]);
  const replaced = dropThreadOnTile(swapped, b, d);
  expect(layoutThreads(replaced)).toEqual([c, d, a]);
  expect(tileGeometry(replaced).dividers).toEqual(tileGeometry(layout).dividers);
  expect(dropThreadOnTile(layout, b, b)).toBe(layout);
  expect(dropThreadOnTile(layout, d, a)).toBe(layout);
  expect(layoutThreads(layout)).toEqual([a, b, c]);
});

it("moves whole groups by their header and individual tabs by their thread identity", () => {
  const first = addTileTab({ ref: a }, a, b);
  const both = addTileTab(splitTile(first, b, "right", c), c, d);
  expect(layoutPanes(both).map(tileTabs)).toEqual([
    [a, b],
    [c, d],
  ]);
  const swapped = dropThreadOnTile(both, b, d, "center", "pane");
  expect(layoutPanes(swapped).map(tileTabs)).toEqual([
    [c, d],
    [a, b],
  ]);
  const exchanged = dropThreadOnTile(swapped, b, c);
  expect(layoutPanes(exchanged).map(tileTabs)).toEqual([
    [b, d],
    [a, c],
  ]);
  const moved = dropThreadOnTile(exchanged, d, c, "top");
  expect(layoutPanes(moved).map(tileTabs)).toEqual([[c], [b, d], [a]]);
  const grouped = addTileTab(moved, a, d);
  expect(layoutPanes(grouped).map(tileTabs)).toEqual([[c], [b], [a, d]]);
  const selected = selectTileTab(grouped, a);
  expect(layoutPanes(selected).map(({ ref }) => ref)).toEqual([c, b, a]);
  expect(parseTileLayout(JSON.parse(JSON.stringify(selected)))).toEqual(selected);
  expect(layoutThreads(removeTile(selected, a))).toEqual([c, b, d]);
  expect(layoutThreads(removePane(selected, d))).toEqual([c, b]);
});

it.each(["left", "right", "top", "bottom"] as const)(
  "drops a pane on the %s edge without duplicating any tabs",
  (edge) => {
    const layout = addTileTab(defaultLayout([a, b, c])!, b, d);
    const moved = dropThreadOnTile(layout, a, d, edge, "pane");
    expect(layoutPanes(moved).map(tileTabs)).toEqual(
      edge === "left" || edge === "top" ? [[b, d], [a], [c]] : [[a], [b, d], [c]],
    );
    expect(tileGeometry(moved).dividers[1]?.direction).toBe(
      edge === "left" || edge === "right" ? "right" : "below",
    );
  },
);

it("keeps larger layouts and their tab groups intact across quick arrangements", () => {
  const refs = Array.from({ length: 11 }, (_, i) =>
    scopeThreadRef(a.environmentId, ThreadId.make("thread-" + i)),
  );
  const layout = addTileTab(defaultLayout(refs)!, refs[2]!, b);
  const restored = parseTileLayout(JSON.parse(JSON.stringify(layout)))!;
  expect(layoutPanes(restored)).toHaveLength(refs.length);
  for (const kind of ["columns", "rows", "grid", "primary"] as const) {
    const arranged = arrangeTiles(restored, kind, b);
    expect(parseTileLayout(arranged)).toEqual(arranged);
    expect(layoutThreads(arranged)).toHaveLength(refs.length + 1);
    expect(
      layoutPanes(arranged).find((leaf) => leaf.ref.environmentId === b.environmentId)?.tabs,
    ).toEqual([refs[2], b]);
    const { panes } = tileGeometry(arranged);
    if (kind === "primary") {
      expect(panes[0]?.ref).toEqual(b);
      expect(panes[0]?.rect.width).toBeGreaterThan(50);
    } else if (kind === "columns" || kind === "rows") {
      for (const pane of panes)
        expect(pane.rect[kind === "columns" ? "width" : "height"]).toBeCloseTo(100 / refs.length);
    }
  }
});

it("keeps the canvas proportional to the number of panes when splitting one side repeatedly", () => {
  const pair = resizeTile(defaultLayout([a, b])!, "", 70);
  const nested = splitTile(splitTile(pair, b, "right", c), c, "right", d);
  const small = tileCanvasGeometry(nested, 400, 280, 900, 600);
  expect(small.canvasWidth).toBe(1600);
  expect(small.canvasHeight).toBe(600);
  expect(small.panes.map(({ rect }) => rect.width)).toEqual([25, 25, 25, 25]);
  expect(small.dividers[0]?.split).toBe(25);
  const wide = tileCanvasGeometry(nested, 400, 280, 5000, 600);
  expect(wide.dividers[0]?.split).toBe(70);
  const mixed = dropThreadOnTile(nested, b, c, "bottom", "pane");
  const tall = tileCanvasGeometry(mixed, 400, 280, 900, 300);
  expect(tall.canvasWidth).toBe(1200);
  expect(tall.canvasHeight).toBe(560);
  expect(tall.panes.map(({ rect }) => rect.height)).toEqual([100, 50, 50, 100]);
});

it("collapses a tab group without losing its slot or changing nested divider paths", () => {
  const layout = addTileTab(resizeTile(defaultLayout([a, b, c])!, "", 60), a, d);
  const collapsed = collapseTile(layout, d);
  expect(parseTileLayout(JSON.parse(JSON.stringify(collapsed)))).toEqual(collapsed);
  expect(layoutThreads(collapsed)).toEqual([a, d, b, c]);
  const geometry = tileCanvasGeometry(collapsed, 432, 310, 640, 700);
  expect(geometry.canvasWidth).toBe(640);
  expect(geometry.panes.map(({ ref }) => ref)).toEqual([b, c]);
  expect(geometry.dividers.map(({ path }) => path)).toEqual(["1"]);
  const resized = resizeTile(collapsed, "1", 55);
  expect(selectTileTab(resized, d)).toEqual(resizeTile(layout, "1", 55));
  expect(selectTileTab(collapsed, a)).toEqual(selectTileTab(layout, a));
  const single = collapseTile(collapsed, b);
  expect(collapseTile(single, c)).toBe(single);
  expect(tileGeometry(single).panes).toEqual([
    { ref: c, rect: { left: 0, top: 0, width: 100, height: 100 } },
  ]);
});

it("snaps a dragged divider near common proportions in pixels while respecting minimum sizes", () => {
  const layout = defaultLayout([a, b])!;
  const wide = tileCanvasGeometry(layout, 400, 280, 1500, 600).dividers[0]!;
  expect(snapTileSplit(33, 1500, wide)).toBeCloseTo(100 / 3);
  expect(snapTileSplit(66.9, 1500, wide)).toBeCloseTo(200 / 3);
  expect(snapTileSplit(50.4, 1500, wide)).toBe(50);
  expect(snapTileSplit(51, 1500, wide)).toBe(51);
  const narrow = tileCanvasGeometry(layout, 400, 280, 1000, 600).dividers[0]!;
  expect(snapTileSplit(33, 1000, narrow)).toBe(40);
  expect(snapTileSplit(68, 1000, narrow)).toBe(60);
});

it("rejects duplicate editors, invalid references and corrupt saved trees", () => {
  const layout = defaultLayout([a, b])!;
  expect(splitTile(layout, b, "right", a)).toBe(layout);
  expect(parseTileLayout({ ...layout, second: { ref: a } })).toBeNull();
  expect(parseTileLayout({ ...layout, first: { ref: { threadId: a.threadId } } })).toBeNull();
  expect(parseTileLayout({ ...layout, split: 100 })).toBeNull();
  expect(parseTileLayout({ ...layout, first: { ref: a, tabs: [a, b] } })).toBeNull();
  expect(parseTileLayout({ ref: a, tabs: [b, c] })).toBeNull();
  const cycle = { ...layout, first: layout, second: layout };
  cycle.first = cycle;
  cycle.second = cycle;
  expect(parseTileLayout(cycle)).toBeNull();
});

it("resumes the saved pane only on a fresh launch and clears the layout on exit", async () => {
  const store = useThreadTileStore.getState();
  const layout = splitTile(resizeTile(defaultLayout([a, b])!, "", 60), b, "below", c);
  store.setLayout(layout, a);
  store.toggleMaximize(b);
  expect(useThreadTileStore.getState().maximized).toBe(true);
  const { storage, name } = useThreadTileStore.persist.getOptions();
  const saved = await storage!.getItem(name!);
  store.setThreads([]);
  await storage!.setItem(name!, saved!);
  await useThreadTileStore.persist.rehydrate();
  expect(useThreadTileStore.getState().layout).toEqual(layout);
  expect(tileStartupPath("/", () => null)).toBe("/remote/thread-a");
  expect(tileStartupPath("/", () => "unsent")).toBe("/draft/unsent");
  expect(tileStartupPath("/local/thread-c", () => null)).toBeNull();
  expect(useThreadTileStore.getState().maximized).toBe(true);
  store.activate(c);
  expect(useThreadTileStore.getState().maximized).toBe(true);
  store.toggleMaximize(c);
  expect(useThreadTileStore.getState().maximized).toBe(false);
  expect(useThreadTileStore.getState().layout).toEqual(layout);
  store.toggleMaximize(b);
  store.activate(d);
  expect(useThreadTileStore.getState().maximized).toBe(false);
  expect(tileStartupPath("/", () => null)).toBeNull();
  store.setThreads([]);
  await useThreadTileStore.persist.rehydrate();
  expect(useThreadTileStore.getState().layout).toBeNull();
});

it("moves tabs by insertion slot without replacing another thread or duplicating the selected tab", () => {
  const group = addTileTab(addTileTab({ ref: a }, a, b), b, c);
  const reordered = dropThreadOnTile(group, c, a, "center", "tab", 2);
  expect(reordered).toEqual({ ref: a, tabs: [b, a, c] });
  expect(dropThreadOnTile(reordered, a, a, "center", "tab", 2)).toBe(reordered);
  const split = dropThreadOnTile(reordered, a, a, "left", "tab");
  expect(layoutPanes(split)).toEqual([{ ref: a }, { ref: c, tabs: [b, c] }]);
  const grouped = addTileTab(split, a, d);
  const inserted = dropThreadOnTile(grouped, c, d, "center", "tab", 0);
  expect(layoutPanes(inserted)).toEqual([{ ref: a }, { ref: d, tabs: [d, b, c] }]);
  const appended = dropThreadOnTile(inserted, a, c, "center", "tab");
  expect(layoutPanes(appended)).toEqual([
    { ref: c, tabs: [a, c] },
    { ref: d, tabs: [d, b] },
  ]);
  expect(parseTileLayout(appended)).toEqual(appended);
});
