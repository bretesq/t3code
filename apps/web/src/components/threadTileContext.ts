import { createContext, type ReactNode } from "react";
import type { ScopedThreadRef } from "@t3tools/contracts";

export const ThreadTileContext = createContext<{
  readonly tiled: boolean;
  readonly threads: readonly ScopedThreadRef[];
  readonly controls: ReactNode;
} | null>(null);
