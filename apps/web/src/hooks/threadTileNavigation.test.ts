import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import {
  arrangeTiles,
  defaultLayout,
  resizeTile,
  splitTile,
  tileCanvasGeometry,
} from "../threadTileLayout";
import { adjacentTile, tileDividerStep } from "./threadTileNavigation";

const a = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("a"));
const b = scopeThreadRef(EnvironmentId.make("remote"), a.threadId);
const c = scopeThreadRef(a.environmentId, ThreadId.make("c"));
const d = scopeThreadRef(a.environmentId, ThreadId.make("d"));

it("targets the overlapping neighbor across uneven rows without wrapping or crossing diagonally", () => {
  const rows = resizeTile(defaultLayout([a, b, c, d])!, "1", 30);
  const { panes } = tileCanvasGeometry(rows, 0, 0, 100, 100);
  expect(adjacentTile(panes, a, "down")).toEqual(c);
  expect(adjacentTile(panes, d, "up")).toEqual(b);
  expect(adjacentTile(panes, c, "right")).toEqual(d);
  expect(adjacentTile(panes, b, "left")).toEqual(a);
  expect(adjacentTile(panes, a, "left")).toBeUndefined();
  const stack = tileCanvasGeometry(arrangeTiles(rows, "primary", a), 0, 0, 100, 100);
  expect(adjacentTile(stack.panes, a, "right")).toEqual(c);
});

it("resizes only the closest enclosing split on each axis within its rendered bounds", () => {
  const nested = splitTile(defaultLayout([a, b, c])!, c, "right", d);
  const geometry = tileCanvasGeometry(nested, 0, 0, 100, 100);
  expect(tileDividerStep(geometry, d, "left")).toEqual({ path: "11", split: 45 });
  expect(tileDividerStep(geometry, c, "up")).toEqual({ path: "1", split: 45 });
  expect(tileDividerStep(geometry, b, "right")).toEqual({ path: "", split: 55 });
  expect(tileDividerStep(geometry, a, "down")).toBeUndefined();
  const tight = tileCanvasGeometry(defaultLayout([a, b])!, 480, 0, 1000, 100);
  expect(tileDividerStep(tight, a, "right")).toEqual({ path: "", split: 52 });
});
