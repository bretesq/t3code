import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { create } from "zustand";

export const MAX_THREAD_TILES = 4;

interface ThreadTileState {
  readonly threads: readonly ScopedThreadRef[];
  readonly setThreads: (threads: readonly ScopedThreadRef[]) => void;
}

export const useThreadTileStore = create<ThreadTileState>((set) => ({
  threads: [],
  setThreads: (threads) => {
    const unique = new Map(threads.map((ref) => [scopedThreadKey(ref), ref]));
    set({ threads: unique.size < 2 ? [] : [...unique.values()].slice(0, MAX_THREAD_TILES) });
  },
}));
