import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { GripVerticalIcon } from "lucide-react";
import { useEffect, useRef } from "react";

import { readThreadShell } from "~/state/entities";
import { startThreadDrag, useThreadContextDrop } from "./chat/threadContextDrag";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

export function ThreadTileDragHandle({ source }: { source: ScopedThreadRef }) {
  const gt = useGT();
  const label = gt`Drag to swap panes`;
  const sensor = useRef<ReturnType<typeof startThreadDrag> | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- release document pointer listeners if the source pane closes mid-drag
  useEffect(() => () => sensor.current?.cancel(), []);
  return (
    <SharedTooltipTrigger
      label={label}
      side="bottom"
      render={
        <span
          role="img"
          aria-label={label}
          className="flex h-6 w-5 touch-none cursor-grab items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground active:cursor-grabbing [-webkit-app-region:no-drag]"
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            event.preventDefault();
            const title = readThreadShell(source)?.title.trim() || gt`New thread`;
            sensor.current?.cancel();
            sensor.current = startThreadDrag(event.nativeEvent, source, title, "pane", () => {});
          }}
        />
      }
    >
      <GripVerticalIcon className="size-4" />
    </SharedTooltipTrigger>
  );
}

export function ThreadTileDropTarget({
  source,
  onDrop,
}: {
  source: ScopedThreadRef;
  onDrop: (incoming: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const ref = useRef<HTMLDivElement>(null);
  useThreadContextDrop(ref, source.environmentId, scopedThreadKey(source), (threads) => {
    const incoming = threads[0];
    if (incoming && threads.length === 1)
      onDrop(scopeThreadRef(incoming.environmentId, incoming.threadId));
  });
  return (
    <div
      ref={ref}
      data-thread-tile-drop
      aria-hidden
      className="group/tile-drop pointer-events-none absolute inset-1 z-50 hidden items-center justify-center rounded-lg border-2 border-primary bg-primary/10 data-thread-context-over:flex"
    >
      <span className="rounded-lg border bg-popover px-3 py-2 text-sm font-medium text-popover-foreground shadow-md">
        <span className="group-data-[thread-context-over=swap]/tile-drop:hidden">{gt`Open thread here`}</span>
        <span className="hidden group-data-[thread-context-over=swap]/tile-drop:inline">{gt`Swap panes`}</span>
      </span>
    </div>
  );
}
