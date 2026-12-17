import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";

import type { tileCanvasGeometry } from "../threadTileLayout";

export type TileGeometry = ReturnType<typeof tileCanvasGeometry>;
type Direction = "left" | "right" | "up" | "down";

const epsilon = 0.000001;

export function adjacentTile(
  panes: TileGeometry["panes"],
  active: ScopedThreadRef,
  direction: Direction,
) {
  const key = scopedThreadKey(active);
  const source = panes.find(({ ref }) => scopedThreadKey(ref) === key)?.rect;
  if (!source) return;
  const horizontal = direction === "left" || direction === "right";
  const along = horizontal ? "left" : "top";
  const size = horizontal ? "width" : "height";
  const across = horizontal ? "top" : "left";
  const breadth = horizontal ? "height" : "width";
  const forward = direction === "right" || direction === "down";
  let nearest: ScopedThreadRef | undefined;
  let bestDistance = Infinity;
  let bestOverlap = 0;
  for (const { ref, rect } of panes) {
    const gap = forward
      ? rect[along] - source[along] - source[size]
      : source[along] - rect[along] - rect[size];
    if (Math.abs(gap) > epsilon) continue;
    const overlap =
      Math.min(source[across] + source[breadth], rect[across] + rect[breadth]) -
      Math.max(source[across], rect[across]);
    if (overlap <= epsilon || overlap < bestOverlap - epsilon) continue;
    const distance = Math.abs(
      rect[across] + rect[breadth] / 2 - source[across] - source[breadth] / 2,
    );
    if (overlap <= bestOverlap + epsilon && distance >= bestDistance - epsilon) continue;
    nearest = ref;
    bestDistance = distance;
    bestOverlap = overlap;
  }
  return nearest;
}

export function tileDividerStep(
  geometry: TileGeometry,
  active: ScopedThreadRef,
  direction: Direction,
) {
  const key = scopedThreadKey(active);
  const pane = geometry.panes.find(({ ref }) => scopedThreadKey(ref) === key)?.rect;
  if (!pane) return;
  const axis = direction === "left" || direction === "right" ? "right" : "below";
  const x = pane.left + pane.width / 2;
  const y = pane.top + pane.height / 2;
  // Dividers are emitted parent first. Both directions must adjust the same boundary.
  const divider = geometry.dividers.findLast(
    ({ direction, rect }) =>
      direction === axis &&
      x > rect.left &&
      x < rect.left + rect.width &&
      y > rect.top &&
      y < rect.top + rect.height,
  );
  if (!divider) return;
  const delta = direction === "left" || direction === "up" ? -5 : 5;
  const split = Math.max(divider.minSplit, Math.min(divider.maxSplit, divider.split + delta));
  return { path: divider.path, split };
}
