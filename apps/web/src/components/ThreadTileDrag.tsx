import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { GripVerticalIcon } from "lucide-react";
import { useEffect, useRef, type PointerEvent } from "react";

import { readThreadShell } from "~/state/entities";
import type { TileDropEdge } from "~/threadTileLayout";
import { startThreadDrag, useThreadContextDrop, type DragOrigin } from "./chat/threadContextDrag";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

export function useThreadTileDrag(source: ScopedThreadRef, origin: "tab" | "pane", title?: string) {
  const gt = useGT();
  const sensor = useRef<ReturnType<typeof startThreadDrag> | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- release document pointer listeners if the source pane closes mid-drag
  useEffect(() => () => sensor.current?.cancel(), []);
  return (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0) return;
    if (origin === "pane") event.preventDefault();
    const label = title || readThreadShell(source)?.title.trim() || gt`New thread`;
    sensor.current?.cancel();
    sensor.current = startThreadDrag(event.nativeEvent, source, label, origin, () => {});
  };
}

export function ThreadTileDragHandle({ source }: { source: ScopedThreadRef }) {
  const gt = useGT();
  const label = gt`Drag to swap panes`;
  const start = useThreadTileDrag(source, "pane");
  return (
    <SharedTooltipTrigger
      label={label}
      side="bottom"
      render={
        <span
          role="img"
          aria-label={label}
          className="flex h-6 w-5 touch-none cursor-grab items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground active:cursor-grabbing [-webkit-app-region:no-drag]"
          onPointerDown={start}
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
  onDrop: (
    incoming: ScopedThreadRef,
    zone: TileDropEdge,
    origin: DragOrigin,
    index?: number,
  ) => void;
}) {
  const gt = useGT();
  const ref = useRef<HTMLDivElement>(null);
  useThreadContextDrop(
    ref,
    source.environmentId,
    scopedThreadKey(source),
    (threads, _, zone, origin, index) => {
      const incoming = threads[0];
      if (incoming && threads.length === 1)
        onDrop(scopeThreadRef(incoming.environmentId, incoming.threadId), zone, origin, index);
    },
  );
  return (
    <div
      ref={ref}
      data-thread-tile-drop={scopedThreadKey(source)}
      aria-hidden
      className="group/tile-drop pointer-events-none absolute inset-1 z-50 hidden items-center justify-center rounded-lg border-2 border-primary bg-primary/10 data-thread-context-over:flex data-[thread-context-over=left]:right-1/2 data-[thread-context-over=right]:left-1/2 data-[thread-context-over=top]:bottom-1/2 data-[thread-context-over=bottom]:top-1/2"
    >
      <span className="rounded-lg border bg-popover px-3 py-2 text-sm font-medium text-popover-foreground shadow-md">
        <span className="hidden group-data-[thread-context-over=tab]/tile-drop:inline">{gt`Add thread tab`}</span>
        <span className="hidden group-data-[thread-context-over=center]/tile-drop:inline">{gt`Open thread here`}</span>
        <span className="hidden group-data-[thread-context-over=left]/tile-drop:inline">{gt`Split left`}</span>
        <span className="hidden group-data-[thread-context-over=right]/tile-drop:inline">{gt`Split right`}</span>
        <span className="hidden group-data-[thread-context-over=top]/tile-drop:inline">{gt`Split above`}</span>
        <span className="hidden group-data-[thread-context-over=bottom]/tile-drop:inline">{gt`Split below`}</span>
        <span className="hidden group-data-[thread-context-over=swap]/tile-drop:inline">{gt`Swap panes`}</span>
      </span>
    </div>
  );
}
