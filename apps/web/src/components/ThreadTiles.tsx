import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ArrowUpLeftIcon, Maximize2Icon, XIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useMediaQuery } from "../hooks/useMediaQuery";
import { useResizeDrag } from "../hooks/useResizeDrag";
import { cn } from "../lib/utils";
import { selectActiveRightPanelSurface, useRightPanelStore } from "../rightPanelStore";
import { useHiddenThreadKeys, useQuietThreadShell } from "../state/entities";
import { buildThreadRouteParams } from "../threadRoutes";
import { useThreadTileStore } from "../threadTileStore";
import { EmbeddedThreadPane } from "./EmbeddedThreadPane";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

function TileAction(props: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <SharedTooltipTrigger
      label={props.label}
      side="bottom"
      render={
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={props.label}
          onClick={props.onClick}
        >
          {props.children}
        </Button>
      }
    />
  );
}

function ThreadTile({
  threadRef,
  first,
  showExit,
}: {
  threadRef: ScopedThreadRef;
  first: boolean;
  showExit: boolean;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const shell = useQuietThreadShell(threadRef);
  const title = shell?.title ?? gt`Thread unavailable`;
  const close = () => {
    const { threads, setThreads } = useThreadTileStore.getState();
    setThreads(threads.filter((ref) => scopedThreadKey(ref) !== scopedThreadKey(threadRef)));
  };
  return (
    <section
      className="group/tile flex min-h-0 min-w-0 flex-col overflow-hidden bg-background [contain:layout]"
      aria-label={title}
    >
      <header
        className={cn(
          "flex shrink-0 items-center gap-2 border-b border-border/60 bg-muted/20 px-3 group-focus-within/tile:border-primary/50 group-focus-within/tile:bg-primary/5",
          first
            ? "drag-region h-(--workspace-topbar-height) wco:pr-(--workspace-native-controls-inset)"
            : "h-9",
        )}
      >
        <SharedTooltipTrigger
          label={title}
          side="bottom"
          render={<h2 className="min-w-0 flex-1 truncate text-sm font-medium" dir="auto" />}
        >
          {title}
        </SharedTooltipTrigger>
        <div className="flex items-center gap-0.5 [-webkit-app-region:no-drag]">
          {showExit ? (
            <TileAction
              label={gt`Exit tiled view`}
              onClick={() => useThreadTileStore.getState().setThreads([])}
            >
              <Maximize2Icon />
            </TileAction>
          ) : null}
          <TileAction
            label={gt`Open in main view`}
            onClick={() =>
              void navigate({
                to: "/$environmentId/$threadId",
                params: buildThreadRouteParams(threadRef),
              })
            }
          >
            <ArrowUpLeftIcon />
          </TileAction>
          <TileAction label={gt`Close tile`} onClick={close}>
            <XIcon />
          </TileAction>
        </div>
      </header>
      <EmbeddedThreadPane threadRef={threadRef} />
    </section>
  );
}

function TileDivider({ split, onChange }: { split: number; onChange: (value: number) => void }) {
  const gt = useGT();
  const resize = useResizeDrag<HTMLDivElement>((event) => {
    const width = event.currentTarget.parentElement?.clientWidth;
    if (!width) return null;
    return {
      edge: "right",
      width: (width * split) / 100,
      bounds: { min: width * 0.3, max: width * 0.7 },
      resize(next) {
        onChange((next / width) * 100);
        return next;
      },
      finish() {},
    };
  });
  return (
    <div
      ref={resize.ref}
      role="separator"
      tabIndex={0}
      aria-label={gt`Resize tiles`}
      aria-orientation="vertical"
      aria-valuenow={Math.round(split)}
      aria-valuemin={30}
      aria-valuemax={70}
      className="absolute inset-y-0 z-20 w-2 -translate-x-1/2 touch-none cursor-col-resize hover:bg-primary/20 focus-visible:bg-primary/30 active:bg-primary/30 [-webkit-app-region:no-drag]"
      style={{ left: split + "%" }}
      onPointerDown={(event) => {
        if (event.button === 0) event.currentTarget.focus({ preventScroll: true });
        resize.onPointerDown(event);
      }}
      onPointerMove={resize.onPointerMove}
      onPointerUp={resize.onPointerUp}
      onPointerCancel={resize.onPointerCancel}
      onLostPointerCapture={resize.onLostPointerCapture}
      onDoubleClick={() => onChange(50)}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        onChange(Math.max(30, Math.min(70, split + (event.key === "ArrowLeft" ? -5 : 5))));
      }}
    />
  );
}

export function ThreadTiles({
  primary,
  children,
}: {
  primary: ScopedThreadRef | null;
  children: ReactNode;
}) {
  const desktop = useMediaQuery("md");
  const threads = useThreadTileStore((state) => state.threads);
  const hidden = useHiddenThreadKeys();
  const [split, setSplit] = useState(50);
  const primaryKey = primary && scopedThreadKey(primary);
  const panel = useRightPanelStore((state) =>
    threads.length ? selectActiveRightPanelSurface(state.byThreadKey, primary) : null,
  );
  const others =
    desktop && threads.some((ref) => scopedThreadKey(ref) === primaryKey)
      ? threads.filter(
          (ref) =>
            scopedThreadKey(ref) !== primaryKey &&
            !hidden.has(threadKey(ref)) &&
            !(
              panel?.kind === "thread" &&
              ref.environmentId === primary?.environmentId &&
              ref.threadId === panel.threadId
            ),
        )
      : [];
  const tiled = others.length > 0;
  return (
    <div
      className={cn(
        tiled ? "relative grid min-h-0 flex-1 gap-px bg-border" : "contents",
        tiled && (others.length === 1 ? "grid-rows-1" : "grid-rows-2"),
      )}
      style={
        tiled
          ? { gridTemplateColumns: `minmax(0, ${split}fr) minmax(0, ${100 - split}fr)` }
          : undefined
      }
    >
      <div
        className={cn(
          tiled
            ? "flex min-h-0 min-w-0 flex-col overflow-hidden bg-background [contain:layout]"
            : "contents",
          others.length === 2 && "row-span-2",
        )}
      >
        {children}
      </div>
      {others.map((ref, index) => (
        <ThreadTile
          key={scopedThreadKey(ref)}
          threadRef={ref}
          first={index === 0}
          showExit={index === 0 && others.length > 1}
        />
      ))}
      {tiled ? <TileDivider split={split} onChange={setSplit} /> : null}
    </div>
  );
}
