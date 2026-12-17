import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { createMemoryStorage, resolveStorage } from "./lib/storage";
import { layoutThreads, parseTileLayout, removeTile, type TileLayout } from "./threadTileLayout";

export interface SavedThreadLayout {
  readonly name: string;
  readonly layout: TileLayout;
  readonly activeKey: string;
}

interface ThreadLayoutLibrary {
  readonly entries: readonly SavedThreadLayout[];
  readonly save: (name: string, layout: TileLayout, active: ScopedThreadRef) => void;
  readonly remove: (name: string) => void;
}

function readEntries(saved: unknown): SavedThreadLayout[] {
  if (!saved || typeof saved !== "object" || !("entries" in saved) || !Array.isArray(saved.entries))
    return [];
  const entries = new Map<string, SavedThreadLayout>();
  for (const item of saved.entries) {
    const name = typeof item?.name === "string" ? item.name.trim() : "";
    if (!name || entries.has(name.toLowerCase())) continue;
    const layout = parseTileLayout(item.layout);
    if (!layout || "ref" in layout) continue;
    const keys = layoutThreads(layout).map(scopedThreadKey);
    const activeKey = keys.includes(item.activeKey) ? item.activeKey : keys[0]!;
    entries.set(name.toLowerCase(), { name, layout, activeKey });
  }
  return [...entries.values()];
}

export const useThreadLayoutLibrary = create<ThreadLayoutLibrary>()(
  persist(
    (set) => ({
      entries: [],
      save: (name, layout, active) => {
        const trimmed = name.trim();
        if (!trimmed || "ref" in layout) return;
        set(({ entries }) => ({
          entries: [
            { name: trimmed, layout, activeKey: scopedThreadKey(active) },
            ...entries.filter((entry) => entry.name.toLowerCase() !== trimmed.toLowerCase()),
          ],
        }));
      },
      remove: (name) =>
        set(({ entries }) => ({ entries: entries.filter((entry) => entry.name !== name) })),
    }),
    {
      name: "t3code:thread-layout-library:v1",
      storage: createJSONStorage(() => {
        try {
          return resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined);
        } catch {
          return createMemoryStorage();
        }
      }),
      partialize: ({ entries }) => ({ entries }),
      merge: (saved, current) => ({ ...current, entries: readEntries(saved) }),
    },
  ),
);

export function restoreThreadLayout(
  saved: SavedThreadLayout,
  available: (ref: ScopedThreadRef) => boolean,
) {
  let layout: TileLayout | null = saved.layout;
  for (const ref of layoutThreads(saved.layout)) {
    if (layout && !available(ref)) layout = removeTile(layout, ref);
  }
  if (!layout || "ref" in layout) return null;
  const threads = layoutThreads(layout);
  const active = threads.find((ref) => scopedThreadKey(ref) === saved.activeKey) ?? threads[0]!;
  return { layout, active };
}
