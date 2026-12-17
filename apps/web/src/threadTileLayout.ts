import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ScopedThreadRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

export const MAX_THREAD_TILES = 4;
export const MIN_TILE_SPLIT = 30;
export const MAX_TILE_SPLIT = 70;

type Direction = "right" | "below";
export type TileLayout =
  | { readonly ref: ScopedThreadRef }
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

export function parseTileLayout(input: unknown): TileLayout | null {
  const seen = new Set<string>();
  function parse(node: unknown, depth: number): TileLayout | null {
    if (!node || typeof node !== "object" || depth >= MAX_THREAD_TILES) return null;
    if ("ref" in node) {
      if (!isThreadRef(node.ref) || "direction" in node || "first" in node || "second" in node)
        return null;
      const ref = scopeThreadRef(node.ref.environmentId, node.ref.threadId);
      const key = scopedThreadKey(ref);
      if (seen.has(key) || seen.size >= MAX_THREAD_TILES) return null;
      seen.add(key);
      return { ref };
    }
    if (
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
    const second = parse(node.second, depth + 1);
    return first && second ? { direction: node.direction, split: node.split, first, second } : null;
  }
  return parse(input, 0);
}

const pair = (direction: Direction, first: TileLayout, second: TileLayout): TileLayout => ({
  direction,
  split: 50,
  first,
  second,
});

export function defaultLayout(threads: readonly ScopedThreadRef[]): TileLayout | null {
  const unique = new Map(threads.map((ref) => [scopedThreadKey(ref), ref]));
  const [a, b, c, d] = [...unique.values()].map((ref) => ({ ref }));
  if (!a || !b) return a ?? null;
  if (!c) return pair("right", a, b);
  if (!d) return pair("right", a, pair("below", b, c));
  return pair("below", pair("right", a, b), pair("right", c, d));
}

export function layoutThreads(layout: TileLayout | null): readonly ScopedThreadRef[] {
  if (!layout) return [];
  if ("ref" in layout) return [layout.ref];
  return [...layoutThreads(layout.first), ...layoutThreads(layout.second)];
}

function replaceTile(
  layout: TileLayout,
  key: string,
  replacement: TileLayout | null,
): TileLayout | null {
  if ("ref" in layout) return scopedThreadKey(layout.ref) === key ? replacement : layout;
  const first = replaceTile(layout.first, key, replacement);
  const second = replaceTile(layout.second, key, replacement);
  if (!first || !second) return first ?? second;
  if (first === layout.first && second === layout.second) return layout;
  return { ...layout, first, second };
}

export function splitTile(
  layout: TileLayout,
  source: ScopedThreadRef,
  direction: Direction,
  target: ScopedThreadRef,
): TileLayout {
  const threads = layoutThreads(layout);
  if (
    threads.length >= MAX_THREAD_TILES ||
    threads.some((ref) => scopedThreadKey(ref) === scopedThreadKey(target))
  )
    return layout;
  return (
    replaceTile(
      layout,
      scopedThreadKey(source),
      pair(direction, { ref: source }, { ref: target }),
    ) ?? layout
  );
}

/** An editor can only be mounted once, so dropping an open thread exchanges the two slots. */
export function dropThreadOnTile(
  layout: TileLayout,
  target: ScopedThreadRef,
  incoming: ScopedThreadRef,
): TileLayout {
  const from = scopedThreadKey(incoming);
  const to = scopedThreadKey(target);
  if (from === to || !layoutThreads(layout).some((ref) => scopedThreadKey(ref) === to)) {
    return layout;
  }
  function visit(node: TileLayout): TileLayout {
    if ("ref" in node) {
      const key = scopedThreadKey(node.ref);
      if (key === to) return { ref: incoming };
      if (key === from) return { ref: target };
      return node;
    }
    return { ...node, first: visit(node.first), second: visit(node.second) };
  }
  return visit(layout);
}

export function removeTile(layout: TileLayout, ref: ScopedThreadRef): TileLayout | null {
  return replaceTile(layout, scopedThreadKey(ref), null);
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

export function tileGeometry(layout: TileLayout) {
  const panes: { ref: ScopedThreadRef; rect: TileRect }[] = [];
  const dividers: { path: string; rect: TileRect; direction: Direction; split: number }[] = [];
  function visit(node: TileLayout, path: string, rect: TileRect) {
    if ("ref" in node) {
      panes.push({ ref: node.ref, rect });
      return;
    }
    dividers.push({ path, rect, direction: node.direction, split: node.split });
    const horizontal = node.direction === "right";
    const size = horizontal ? "width" : "height";
    const offset = horizontal ? "left" : "top";
    const first = (rect[size] * node.split) / 100;
    visit(node.first, path + "0", { ...rect, [size]: first });
    visit(node.second, path + "1", {
      ...rect,
      [offset]: rect[offset] + first,
      [size]: rect[size] - first,
    });
  }
  visit(layout, "", { left: 0, top: 0, width: 100, height: 100 });
  return { panes, dividers };
}
