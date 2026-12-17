import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ScopedThreadRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

export const MIN_TILE_SPLIT = 30;
export const MAX_TILE_SPLIT = 70;

type Direction = "right" | "below";
export type TileArrangement = "columns" | "rows" | "grid" | "primary";
export type TileDropEdge = "left" | "right" | "top" | "bottom" | "center";
export interface TileLeaf {
  readonly collapsed?: boolean;
  readonly ref: ScopedThreadRef;
  readonly tabs?: readonly ScopedThreadRef[];
}

export type TileLayout =
  | TileLeaf
  | {
      readonly direction: Direction;
      readonly split: number;
      readonly first: TileLayout;
      readonly second: TileLayout;
    };

export interface TileRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

const isThreadRef = Schema.is(ScopedThreadRef);

const same = (a: ScopedThreadRef, b: ScopedThreadRef) =>
  a.environmentId === b.environmentId && a.threadId === b.threadId;

export function tileTabs(leaf: TileLeaf): readonly ScopedThreadRef[] {
  return leaf.tabs ?? [leaf.ref];
}

function tabGroup(tabs: readonly ScopedThreadRef[], ref: ScopedThreadRef): TileLeaf {
  return tabs.length > 1 ? { ref, tabs } : { ref };
}

export function parseTileLayout(input: unknown): TileLayout | null {
  const seen = new Set<string>();
  function parse(node: unknown, depth: number): TileLayout | null {
    // Bound untrusted storage before recursing or mounting editors.
    if (!node || typeof node !== "object" || depth > 256) return null;
    if ("ref" in node) {
      if (!isThreadRef(node.ref) || "direction" in node || "first" in node || "second" in node)
        return null;
      const selected = node.ref;
      const values = "tabs" in node ? node.tabs : [selected];
      if (!Array.isArray(values) || !values.length || seen.size + values.length > 4096) return null;
      const tabs: ScopedThreadRef[] = [];
      for (const value of values) {
        if (!isThreadRef(value)) return null;
        const ref = scopeThreadRef(value.environmentId, value.threadId);
        const key = scopedThreadKey(ref);
        if (seen.has(key)) return null;
        seen.add(key);
        tabs.push(ref);
      }
      const active = tabs.find((ref) => same(ref, selected));
      if (!active) return null;
      const group = tabGroup(tabs, active);
      return "collapsed" in node && node.collapsed === true ? { ...group, collapsed: true } : group;
    }
    if (
      "tabs" in node ||
      !("direction" in node) ||
      (node.direction !== "right" && node.direction !== "below") ||
      !("split" in node) ||
      typeof node.split !== "number" ||
      !Number.isFinite(node.split) ||
      node.split < MIN_TILE_SPLIT ||
      node.split > MAX_TILE_SPLIT ||
      !("first" in node) ||
      !("second" in node)
    )
      return null;
    const first = parse(node.first, depth + 1);
    if (!first) return null;
    const second = parse(node.second, depth + 1);
    return second ? { direction: node.direction, split: node.split, first, second } : null;
  }
  const layout = parse(input, 0);
  return layout && layoutPanes(layout).some((leaf) => !leaf.collapsed) ? layout : null;
}

const pair = (
  direction: Direction,
  first: TileLayout,
  second: TileLayout,
  split = 50,
): TileLayout => ({
  direction,
  split,
  first,
  second,
});

function line(nodes: readonly TileLayout[], direction: Direction): TileLayout {
  if (nodes.length === 1) return nodes[0]!;
  const middle = Math.ceil(nodes.length / 2);
  return pair(
    direction,
    line(nodes.slice(0, middle), direction),
    line(nodes.slice(middle), direction),
    (100 * middle) / nodes.length,
  );
}

function grid(panes: readonly TileLeaf[]): TileLayout {
  const rows = Math.ceil(panes.length / Math.ceil(Math.sqrt(panes.length)));
  return line(
    Array.from({ length: rows }, (_, i) => {
      const start = Math.ceil((i * panes.length) / rows);
      const end = Math.ceil(((i + 1) * panes.length) / rows);
      return line(panes.slice(start, end), "right");
    }),
    "below",
  );
}

export function defaultLayout(threads: readonly ScopedThreadRef[]): TileLayout | null {
  const unique = new Map(threads.map((ref) => [scopedThreadKey(ref), ref]));
  const panes = [...unique.values()].map((ref) => ({ ref }));
  if (panes.length === 3) return pair("right", panes[0]!, pair("below", panes[1]!, panes[2]!));
  return panes.length ? grid(panes) : null;
}

export function layoutPanes(layout: TileLayout | null): readonly TileLeaf[] {
  const panes: TileLeaf[] = [];
  function visit(node: TileLayout) {
    if ("ref" in node) panes.push(node);
    else {
      visit(node.first);
      visit(node.second);
    }
  }
  if (layout) visit(layout);
  return panes;
}

export function layoutThreads(layout: TileLayout | null): readonly ScopedThreadRef[] {
  return layoutPanes(layout).flatMap(tileTabs);
}

function hasTab(leaf: TileLeaf, ref: ScopedThreadRef) {
  return same(leaf.ref, ref) || leaf.tabs?.some((tab) => same(tab, ref)) === true;
}

export function arrangeTiles(
  layout: TileLayout,
  kind: TileArrangement,
  activeRef: ScopedThreadRef,
): TileLayout {
  if ("ref" in layout) return layout;
  const panes = layoutPanes(layout);
  if (kind === "grid") return grid(panes);
  if (kind === "primary") {
    const primary = panes.find((leaf) => hasTab(leaf, activeRef)) ?? panes[0]!;
    return pair(
      "right",
      primary,
      line(
        panes.filter((leaf) => leaf !== primary),
        "below",
      ),
      60,
    );
  }
  return line(panes, kind === "columns" ? "right" : "below");
}

function mapPanes(
  layout: TileLayout,
  update: (leaf: TileLeaf) => TileLayout | null,
): TileLayout | null {
  if ("ref" in layout) return update(layout);
  const first = mapPanes(layout.first, update);
  const second = mapPanes(layout.second, update);
  if (!first || !second) return first ?? second;
  if (first === layout.first && second === layout.second) return layout;
  return { ...layout, first, second };
}

export function selectTileTab(layout: TileLayout, ref: ScopedThreadRef): TileLayout {
  return mapPanes(layout, (leaf) =>
    (leaf.collapsed || !same(leaf.ref, ref)) && hasTab(leaf, ref)
      ? tabGroup(tileTabs(leaf), ref)
      : leaf,
  )!;
}

export function collapseTile(layout: TileLayout, ref: ScopedThreadRef): TileLayout {
  if (!layoutPanes(layout).some((leaf) => !leaf.collapsed && !hasTab(leaf, ref))) return layout;
  return mapPanes(layout, (leaf) => (hasTab(leaf, ref) ? { ...leaf, collapsed: true } : leaf))!;
}

function withoutTab(leaf: TileLeaf, ref: ScopedThreadRef): TileLeaf | null {
  const tabs = tileTabs(leaf);
  const index = tabs.findIndex((tab) => same(tab, ref));
  if (index < 0) return leaf;
  if (tabs.length === 1) return null;
  const remaining = tabs.toSpliced(index, 1);
  const selected = same(leaf.ref, ref) ? (remaining[index] ?? remaining[index - 1]!) : leaf.ref;
  const group = tabGroup(remaining, selected);
  return leaf.collapsed ? { ...group, collapsed: true } : group;
}

export function addTileTab(
  layout: TileLayout,
  source: ScopedThreadRef,
  incoming: ScopedThreadRef,
): TileLayout {
  const target = layoutPanes(layout).find((leaf) => hasTab(leaf, source));
  if (!target) return layout;
  if (hasTab(target, incoming)) return selectTileTab(layout, incoming);
  return insertTab(layout, target, incoming);
}

function insertTab(
  layout: TileLayout,
  target: TileLeaf,
  incoming: ScopedThreadRef,
  index?: number,
) {
  const tabs = [...tileTabs(target)];
  const old = tabs.findIndex((tab) => same(tab, incoming));
  let slot = index ?? tabs.length;
  if (old >= 0) {
    // The pointer identifies a gap in the original strip, before removing the source.
    if (old < slot) slot--;
    if (old === slot) return selectTileTab(layout, incoming);
    tabs.splice(old, 1);
  }
  tabs.splice(slot, 0, incoming);
  return mapPanes(layout, (leaf) =>
    leaf === target ? { ...leaf, ref: incoming, tabs } : withoutTab(leaf, incoming),
  )!;
}

export function moveTileTab(
  layout: TileLayout,
  incoming: ScopedThreadRef,
  target: ScopedThreadRef,
  index?: number,
): TileLayout {
  const panes = layoutPanes(layout);
  const to = panes.find((leaf) => hasTab(leaf, target));
  if (!to || !panes.some((leaf) => hasTab(leaf, incoming))) return layout;
  return insertTab(layout, to, incoming, index);
}

export function splitTile(
  layout: TileLayout,
  source: ScopedThreadRef,
  direction: Direction,
  target: ScopedThreadRef,
): TileLayout {
  if (layoutThreads(layout).some((ref) => same(ref, target))) return layout;
  return mapPanes(layout, (leaf) =>
    hasTab(leaf, source) ? pair(direction, leaf, { ref: target }) : leaf,
  )!;
}

function exchangeTab(leaf: TileLeaf, oldRef: ScopedThreadRef, next: ScopedThreadRef): TileLeaf {
  const tabs = tileTabs(leaf).map((tab) => (same(tab, oldRef) ? next : tab));
  const group = tabGroup(tabs, same(leaf.ref, oldRef) ? next : leaf.ref);
  return leaf.collapsed ? { ...group, collapsed: true } : group;
}

export function dropThreadOnTile(
  layout: TileLayout,
  target: ScopedThreadRef,
  incoming: ScopedThreadRef,
  edge: TileDropEdge = "center",
  origin: "thread" | "pane" | "tab" = "thread",
  index?: number,
): TileLayout {
  if (origin === "tab" && edge === "center") return moveTileTab(layout, incoming, target, index);
  if (same(target, incoming) && origin !== "tab") return layout;
  const panes = layoutPanes(layout);
  const from = panes.find((leaf) => hasTab(leaf, incoming));
  const to = panes.find((leaf) => hasTab(leaf, target));
  if (!to || (origin !== "thread" && !from)) return layout;
  if (from === to && (origin === "pane" || !from.tabs)) return layout;
  if (edge === "center") {
    if (from === to) return selectTileTab(layout, incoming);
    return mapPanes(layout, (leaf) => {
      if (leaf === to) return origin === "pane" ? from! : exchangeTab(leaf, target, incoming);
      if (leaf === from) return origin === "pane" ? to : exchangeTab(leaf, incoming, target);
      return leaf;
    })!;
  }
  const moving = origin === "pane" ? from! : { ref: incoming };
  const direction = edge === "left" || edge === "right" ? "right" : "below";
  return mapPanes(layout, (leaf) => {
    const remaining = leaf !== from ? leaf : origin === "pane" ? null : withoutTab(leaf, incoming);
    if (leaf !== to || !remaining) return remaining;
    return edge === "left" || edge === "top"
      ? pair(direction, moving, remaining)
      : pair(direction, remaining, moving);
  })!;
}

export function removeTile(layout: TileLayout, ref: ScopedThreadRef): TileLayout | null {
  return mapPanes(layout, (leaf) => withoutTab(leaf, ref));
}

export function removePane(layout: TileLayout, ref: ScopedThreadRef): TileLayout | null {
  return mapPanes(layout, (leaf) => (hasTab(leaf, ref) ? null : leaf));
}

export function resizeTile(layout: TileLayout, path: string, split: number): TileLayout {
  if ("ref" in layout || !Number.isFinite(split)) return layout;
  if (path === "")
    return { ...layout, split: Math.min(MAX_TILE_SPLIT, Math.max(MIN_TILE_SPLIT, split)) };
  const side = path[0] === "0" ? "first" : path[0] === "1" ? "second" : null;
  if (side === null) return layout;
  const next = resizeTile(layout[side], path.slice(1), split);
  return next === layout[side] ? layout : { ...layout, [side]: next };
}

export function snapTileSplit(
  split: number,
  length: number,
  { minSplit, maxSplit }: { minSplit: number; maxSplit: number },
) {
  const snap = [100 / 3, 50, 200 / 3].find(
    (ratio) => (Math.abs(split - ratio) * length) / 100 <= 8,
  );
  return Math.max(minSplit, Math.min(maxSplit, snap ?? split));
}

export function tileGeometry(layout: TileLayout) {
  const { panes, dividers } = tileCanvasGeometry(layout, 0, 0, 100, 100);
  return { panes, dividers };
}

export function tileCanvasGeometry(
  layout: TileLayout,
  minWidth: number,
  minHeight: number,
  availableWidth: number,
  availableHeight: number,
) {
  // Clamp against each subtree rather than scaling up the entire canvas to fit its
  // smallest leaf. Repeated splits on one side would otherwise double it at every level.
  const minimum = new Map<TileLayout, { width: number; height: number }>();
  function measure(node: TileLayout): { width: number; height: number } | null {
    if ("ref" in node) {
      if (node.collapsed) return null;
      const size = { width: minWidth, height: minHeight };
      minimum.set(node, size);
      return size;
    }
    const first = measure(node.first);
    const second = measure(node.second);
    const size =
      !first || !second
        ? (first ?? second)
        : node.direction === "right"
          ? { width: first.width + second.width, height: Math.max(first.height, second.height) }
          : { height: first.height + second.height, width: Math.max(first.width, second.width) };
    if (size) minimum.set(node, size);
    return size;
  }
  const min = measure(layout) ?? { width: 0, height: 0 };
  const canvasWidth = Math.max(availableWidth, min.width, 1);
  const canvasHeight = Math.max(availableHeight, min.height, 1);
  const panes: { ref: ScopedThreadRef; rect: TileRect }[] = [];
  const dividers: {
    path: string;
    rect: TileRect;
    direction: Direction;
    split: number;
    minSplit: number;
    maxSplit: number;
  }[] = [];
  function visit(node: TileLayout, path: string, rect: TileRect) {
    if ("ref" in node) {
      if (!node.collapsed) panes.push({ ref: node.ref, rect });
      return;
    }
    // Skip empty branches without changing the stored paths used to resize their siblings.
    const firstMin = minimum.get(node.first);
    const secondMin = minimum.get(node.second);
    if (!firstMin) return visit(node.second, path + "1", rect);
    if (!secondMin) return visit(node.first, path + "0", rect);
    const horizontal = node.direction === "right";
    const size = horizontal ? "width" : "height";
    const offset = horizontal ? "left" : "top";
    const pixels = horizontal ? canvasWidth : canvasHeight;
    const low = (firstMin[size] * 100) / pixels;
    const high = rect[size] - (secondMin[size] * 100) / pixels;
    const first = Math.max(low, Math.min(high, (rect[size] * node.split) / 100));
    const split = (first * 100) / rect[size];
    const minSplit = Math.min(split, Math.max(MIN_TILE_SPLIT, (low * 100) / rect[size]));
    const maxSplit = Math.max(split, Math.min(MAX_TILE_SPLIT, (high * 100) / rect[size]));
    dividers.push({ path, rect, direction: node.direction, split, minSplit, maxSplit });
    visit(node.first, path + "0", { ...rect, [size]: first });
    visit(node.second, path + "1", {
      ...rect,
      [offset]: rect[offset] + first,
      [size]: rect[size] - first,
    });
  }
  visit(layout, "", { left: 0, top: 0, width: 100, height: 100 });
  return { panes, dividers, canvasWidth, canvasHeight };
}
