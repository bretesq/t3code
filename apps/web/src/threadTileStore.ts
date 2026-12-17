import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { createMemoryStorage, resolveStorage } from "./lib/storage";
import { defaultLayout, layoutThreads, parseTileLayout, type TileLayout } from "./threadTileLayout";
export { MAX_THREAD_TILES } from "./threadTileLayout";

interface ThreadTileState {
  readonly threads: readonly ScopedThreadRef[];
  readonly layout: TileLayout | null;
  readonly activeKey: string | null;
  readonly maximized: boolean;
  readonly toggleMaximize: (ref: ScopedThreadRef) => void;
  readonly setThreads: (
    threads: readonly ScopedThreadRef[],
    active?: ScopedThreadRef | null,
  ) => void;
  readonly setLayout: (layout: TileLayout | null, active: ScopedThreadRef | null) => void;
  readonly activate: (ref: ScopedThreadRef | null) => void;
}

function tileState(layout: TileLayout | null, key: string | null, maximized = false) {
  if (!layout || "ref" in layout)
    return { layout: null, threads: [], activeKey: null, maximized: false };
  const threads = layoutThreads(layout);
  const activeKey = threads.some((ref) => scopedThreadKey(ref) === key) ? key : null;
  return { layout, threads, activeKey, maximized: maximized && activeKey !== null };
}

export const useThreadTileStore = create<ThreadTileState>()(
  persist(
    (set, get) => ({
      threads: [],
      layout: null,
      activeKey: null,
      maximized: false,
      toggleMaximize: (ref) => {
        const { threads, maximized } = get();
        const activeKey = scopedThreadKey(ref);
        if (threads.some((thread) => scopedThreadKey(thread) === activeKey)) {
          set({ activeKey, maximized: !maximized });
        }
      },
      setThreads: (threads, active) =>
        get().setLayout(defaultLayout(threads), active ?? threads[0] ?? null),
      setLayout: (layout, active) => set(tileState(layout, active && scopedThreadKey(active))),
      activate: (ref) => {
        const state = get();
        const key = ref && scopedThreadKey(ref);
        const activeKey = state.threads.some((entry) => scopedThreadKey(entry) === key)
          ? key
          : null;
        if (state.activeKey !== activeKey)
          set({ activeKey, maximized: activeKey !== null && state.maximized });
      },
    }),
    {
      name: "t3code:thread-tiles:v1",
      storage: createJSONStorage(() => {
        try {
          return resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined);
        } catch {
          return createMemoryStorage();
        }
      }),
      partialize: ({ layout, activeKey, maximized }) => ({ layout, activeKey, maximized }),
      merge: (saved, current) => {
        const data = saved as Partial<ThreadTileState> | null;
        return {
          ...current,
          ...tileState(
            parseTileLayout(data?.layout),
            data?.activeKey ?? null,
            data?.maximized === true,
          ),
        };
      },
    },
  ),
);

export function tileStartupPath(href: string, draftFor: (ref: ScopedThreadRef) => string | null) {
  if (href !== "/") return null;
  const { activeKey, threads } = useThreadTileStore.getState();
  const ref = threads.find((thread) => scopedThreadKey(thread) === activeKey);
  if (!ref) return null;
  const draft = draftFor(ref);
  return draft
    ? "/draft/" + encodeURIComponent(draft)
    : "/" + encodeURIComponent(ref.environmentId) + "/" + encodeURIComponent(ref.threadId);
}
