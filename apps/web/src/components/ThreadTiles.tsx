import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { Maximize2Icon, MinusIcon, Minimize2Icon, PanelTopOpenIcon, XIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ComponentType, type CSSProperties } from "react";

import { useComposerDraftStore, type DraftId } from "../composerDraftStore";
import {
  ComposerHandleContext,
  useComposerHandleContext,
  type ComposerHandleRef,
} from "../composerHandleContext";
import { useThreadTileShortcuts } from "../hooks/useThreadTileShortcuts";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";
import { readThreadShell, useHiddenThreadKeys, useQuietThreadShell } from "../state/entities";
import { buildThreadRouteParams, type ThreadRouteTarget } from "../threadRoutes";
import {
  addTileTab,
  arrangeTiles,
  layoutPanes,
  removePane,
  selectTileTab,
  tileCanvasGeometry,
  tileTabs,
  collapseTile,
  snapTileSplit,
  type TileLeaf,
  dropThreadOnTile,
  layoutThreads,
  removeTile,
  resizeTile,
  splitTile,
  tileGeometry,
  type TileLayout,
  type TileRect,
} from "../threadTileLayout";
import { useThreadTileStore } from "../threadTileStore";
import { BackgroundThreadContext, HiddenThreadContext } from "./chat/backgroundThread";
import { SplitThreadControls } from "./SplitThreadControls";
import { ThreadLayoutMenu } from "./ThreadLayoutMenu";
import { ThreadTileDragHandle, ThreadTileDropTarget } from "./ThreadTileDrag";
import { ThreadPaneActivity, ThreadPaneTabs, usePaneTitle } from "./ThreadPaneTabs";
import { ThreadTileContext } from "./threadTileContext";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

type PaneView = ComponentType<{ target: ThreadRouteTarget; background: boolean }>;
type Divider = ReturnType<typeof tileGeometry>["dividers"][number];

export function useActivateThread() {
  const navigate = useNavigate();
  return (ref: ScopedThreadRef) => {
    useThreadTileStore.getState().activate(ref);
    const draftId = useComposerDraftStore.getState().getDraftIdByRef(ref);
    void (draftId
      ? navigate({ to: "/draft/$draftId", params: { draftId }, replace: true })
      : navigate({
          to: "/$environmentId/$threadId",
          params: buildThreadRouteParams(ref),
          replace: true,
        }));
  };
}

interface PaneActions {
  maximized: boolean;
  paneCount: number;
  tabs: readonly ScopedThreadRef[];
  onCycle: (direction: "previous" | "next") => void;
}

function TileControls({
  maximized,
  paneCount,
  tabs,
  onCycle,
  source,
  active,
  layout,
  threads,
}: PaneActions & {
  source: ScopedThreadRef;
  active: ScopedThreadRef;
  layout: TileLayout | null;
  threads: readonly ScopedThreadRef[];
}) {
  const gt = useGT();
  const activate = useActivateThread();
  const newThread = useNewThreadHandler();
  const split = (direction: "right" | "below" | "tab", target: ScopedThreadRef | null) => {
    const add = (ref: ScopedThreadRef) => {
      const base = layout ?? { ref: source };
      const next =
        direction === "tab"
          ? addTileTab(base, source, ref)
          : splitTile(base, source, direction, ref);
      useThreadTileStore.getState().setLayout(next, ref, direction === "tab" && maximized);
    };
    if (target) {
      add(target);
      activate(target);
      return;
    }
    const projectId =
      readThreadShell(source)?.projectId ??
      useComposerDraftStore.getState().getDraftSessionByRef(source)?.projectId;
    if (projectId) {
      void newThread(scopeProjectRef(source.environmentId, projectId), {
        onSplit: (id) => add(scopeThreadRef(source.environmentId, id)),
      });
    }
  };
  const close = () => {
    if (!layout) return;
    const next = removePane(layout, source);
    const closingActive = scopedThreadKey(active) === scopedThreadKey(source);
    const remaining = layoutPanes(next);
    const focus = closingActive
      ? (remaining.find((pane) => !pane.collapsed) ?? remaining[0])?.ref
      : active;
    useThreadTileStore.getState().setLayout(next, focus ?? null);
    if (closingActive && focus) activate(focus);
  };
  const collapse = () => {
    if (!layout) return;
    const next = collapseTile(layout, source);
    const closingActive = scopedThreadKey(active) === scopedThreadKey(source);
    const focus = closingActive ? layoutPanes(next).find((pane) => !pane.collapsed)?.ref : active;
    if (!focus || next === layout) return;
    useThreadTileStore.getState().setLayout(next, focus);
    if (closingActive) activate(focus);
  };
  const maximizeLabel = maximized ? gt`Restore panes` : gt`Maximize pane`;
  const toggleMaximize = () => {
    useThreadTileStore.getState().toggleMaximize(source);
    if (scopedThreadKey(active) !== scopedThreadKey(source)) activate(source);
  };
  const exit = () => {
    useThreadTileStore.getState().setThreads([]);
    if (scopedThreadKey(active) !== scopedThreadKey(source)) activate(source);
  };
  return (
    <div
      data-tile-actions
      className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]"
    >
      {layout && tabs.length < 2 ? <ThreadPaneActivity source={source} /> : null}
      {paneCount > 1 && !maximized ? <ThreadTileDragHandle source={source} /> : null}
      <SplitThreadControls source={source} excluded={threads} onSplit={split} />
      <ThreadLayoutMenu
        layout={layout}
        active={active}
        paneCount={paneCount}
        onArrange={(kind) => {
          if (layout)
            useThreadTileStore.getState().setLayout(arrangeTiles(layout, kind, active), active);
        }}
        onOpen={(next, focus) => {
          useThreadTileStore.getState().setLayout(next, focus);
          activate(focus);
        }}
        onCycle={onCycle}
        onExit={exit}
      />
      {paneCount > 1 ? (
        <>
          {!maximized ? (
            <SharedTooltipTrigger
              label={gt`Collapse pane`}
              side="bottom"
              render={
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={gt`Collapse pane`}
                  onClick={collapse}
                >
                  <MinusIcon />
                </Button>
              }
            />
          ) : null}
          <SharedTooltipTrigger
            label={maximizeLabel}
            side="bottom"
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={maximizeLabel}
                onClick={toggleMaximize}
              >
                {maximized ? <Minimize2Icon /> : <Maximize2Icon />}
              </Button>
            }
          />
          <SharedTooltipTrigger
            label={gt`Close tile`}
            side="bottom"
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Close tile`}
                onClick={close}
              >
                <XIcon />
              </Button>
            }
          />
        </>
      ) : null}
    </div>
  );
}

function CollapsedPane({ pane }: { pane: TileLeaf }) {
  const gt = useGT();
  const activate = useActivateThread();
  const title = usePaneTitle(pane.ref, false);
  const label = gt`Restore pane ${{ title }}`;
  return (
    <Button
      size="xs"
      variant="outline"
      className="max-w-60 shrink-0"
      aria-label={label}
      title={label}
      onClick={() => activate(pane.ref)}
    >
      <PanelTopOpenIcon />
      <span dir="auto" className="truncate">
        {title}
      </span>
      {pane.tabs ? (
        <span className="text-muted-foreground tabular-nums">{pane.tabs.length}</span>
      ) : null}
      <ThreadPaneActivity source={pane.ref} />
    </Button>
  );
}

function rectStyle(rect: TileRect): CSSProperties {
  return {
    left: rect.left + "%",
    top: rect.top + "%",
    width: rect.width + "%",
    height: rect.height + "%",
  };
}

function TileDivider({
  divider,
  resize,
}: {
  divider: Divider;
  resize: (value: number, commit: boolean) => void;
}) {
  const gt = useGT();
  const pending = useRef<number | null>(null);
  const vertical = divider.direction === "right";
  const { rect, split } = divider;
  const position = vertical
    ? { left: rect.left + (rect.width * split) / 100, top: rect.top, width: 0, height: rect.height }
    : {
        left: rect.left,
        top: rect.top + (rect.height * split) / 100,
        width: rect.width,
        height: 0,
      };
  const reduceKey = vertical ? "ArrowLeft" : "ArrowUp";
  const increaseKey = vertical ? "ArrowRight" : "ArrowDown";
  return (
    <div
      className="absolute"
      style={{ ...rectStyle(position), zIndex: Math.max(1, 24 - divider.path.length) }}
    >
      <div
        role="separator"
        tabIndex={0}
        aria-label={gt`Resize tiles`}
        aria-orientation={vertical ? "vertical" : "horizontal"}
        aria-valuenow={Math.round(split)}
        aria-valuemin={Math.round(divider.minSplit)}
        aria-valuemax={Math.round(divider.maxSplit)}
        className={cn(
          "absolute touch-none before:absolute before:bg-border hover:before:bg-primary focus-visible:before:bg-primary active:before:bg-primary [-webkit-app-region:no-drag]",
          vertical
            ? "h-full w-2 -translate-x-1/2 cursor-col-resize before:inset-y-0 before:left-1/2 before:w-px"
            : "h-2 w-full -translate-y-1/2 cursor-row-resize before:inset-x-0 before:top-1/2 before:h-px",
        )}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.focus({ preventScroll: true });
          pending.current = null;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const box = event.currentTarget.closest("[data-tile-layout]")?.getBoundingClientRect();
          if (!box) return;
          const span = vertical ? box.width : box.height;
          const length = (span * (vertical ? rect.width : rect.height)) / 100;
          if (!length) return;
          const start = vertical
            ? box.left + (rect.left * span) / 100
            : box.top + (rect.top * span) / 100;
          const offset = (vertical ? event.clientX : event.clientY) - start;
          const value = snapTileSplit((offset * 100) / length, length, divider);
          if (pending.current === value) return;
          pending.current = value;
          resize(value, false);
        }}
        onLostPointerCapture={() => {
          if (pending.current !== null) resize(pending.current, true);
          pending.current = null;
        }}
        onDoubleClick={() => resize(50, true)}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          if (event.key === "Enter") {
            event.preventDefault();
            resize(50, true);
            return;
          }
          if (event.key !== reduceKey && event.key !== increaseKey) return;
          event.preventDefault();
          const next = Math.max(
            divider.minSplit,
            Math.min(divider.maxSplit, split + (event.key === reduceKey ? -5 : 5)),
          );
          if (next !== split) resize(next, true);
        }}
      />
    </div>
  );
}

function WorkspacePane({
  maximized,
  paneCount,
  tabs,
  onCycle,
  source,
  active,
  current,
  target,
  rect,
  layout,
  threads,
  background,
  desktop,
  View,
}: PaneActions & {
  source: ScopedThreadRef | null;
  active: ScopedThreadRef | null;
  current: boolean;
  target: ThreadRouteTarget;
  rect: TileRect | null;
  layout: TileLayout | null;
  threads: readonly ScopedThreadRef[];
  background: boolean;
  desktop: boolean;
  View: PaneView;
}) {
  const activate = useActivateThread();
  const inherited = useComposerHandleContext();
  const local = useRef<ComposerHandleRef["current"]>(null);
  const shell = useQuietThreadShell(layout ? source : null);
  const gt = useGT();
  const draftId = useComposerDraftStore((s) =>
    source && !current ? s.getDraftIdByRef(source) : null,
  );
  const select = (event: React.SyntheticEvent) => {
    if (
      !source ||
      current ||
      background ||
      !(event.target instanceof Element) ||
      event.target.closest("[data-tile-actions]")
    )
      return;
    activate(source);
  };
  const concealed = maximized && !current;
  const controls =
    desktop && source && active ? (
      <TileControls
        paneCount={paneCount}
        tabs={tabs}
        maximized={maximized}
        onCycle={onCycle}
        source={source}
        active={active}
        layout={layout}
        threads={threads}
      />
    ) : null;
  const shown: ThreadRouteTarget =
    current || !source
      ? target
      : draftId
        ? { kind: "draft", draftId }
        : { kind: "server", threadRef: source };
  return (
    <div
      className={cn(
        layout
          ? "@container/thread-tile absolute flex min-h-0 min-w-0 flex-col overflow-hidden bg-background [contain:layout]"
          : "contents",
        layout &&
          current &&
          "after:pointer-events-none after:absolute after:inset-x-0 after:top-0 after:z-50 after:h-0.5 after:bg-primary/60",
      )}
      data-tile-drop-host={desktop && source ? "" : undefined}
      data-thread-tile={layout && source ? scopedThreadKey(source) : undefined}
      role={layout ? "region" : undefined}
      aria-label={layout ? (shell?.title ?? gt`New thread`) : undefined}
      inert={concealed}
      style={concealed ? { display: "none" } : rect ? rectStyle(rect) : undefined}
      onPointerDownCapture={select}
      onFocusCapture={select}
    >
      {layout && source && tabs.length > 1 ? (
        <ThreadPaneTabs
          tabs={tabs}
          selected={source}
          onSelect={activate}
          onClose={(ref) => {
            const next = removeTile(layout, ref);
            const closingActive = active && scopedThreadKey(active) === scopedThreadKey(ref);
            const focus = closingActive
              ? layoutPanes(next).find((leaf) =>
                  tabs.some((tab) => scopedThreadKey(tab) === scopedThreadKey(leaf.ref)),
                )?.ref
              : active;
            useThreadTileStore.getState().setLayout(next, focus ?? null, maximized);
            if (closingActive && focus) activate(focus);
          }}
        />
      ) : null}
      <div
        className={
          tabs.length > 1
            ? "relative flex min-h-0 min-w-0 flex-1 flex-col [contain:layout]"
            : "contents"
        }
      >
        <ThreadTileContext value={{ tiled: layout !== null, threads, controls }}>
          <BackgroundThreadContext value={background || !current}>
            <ComposerHandleContext value={current ? inherited : local}>
              <HiddenThreadContext value={background || concealed}>
                <View target={shown} background={background || !current} />
              </HiddenThreadContext>
            </ComposerHandleContext>
          </BackgroundThreadContext>
        </ThreadTileContext>
      </div>
      {source && desktop && !background && !concealed ? (
        <ThreadTileDropTarget
          source={source}
          onDrop={(incoming, zone, origin, index) => {
            const base = layout ?? { ref: source };
            const next = dropThreadOnTile(base, source, incoming, zone, origin, index);
            if (next === base) return;
            useThreadTileStore.getState().setLayout(next, incoming, maximized && zone === "center");
            activate(incoming);
          }}
        />
      ) : null}
    </div>
  );
}

export function ThreadTiles({
  target,
  background,
  View,
}: {
  target: ThreadRouteTarget;
  background: boolean;
  View: PaneView;
}) {
  const desktop = useMediaQuery("md");
  const draftId: DraftId | null = target.kind === "draft" ? target.draftId : null;
  const draft = useComposerDraftStore((s) => (draftId ? s.getDraftSession(draftId) : null));
  const redirect = useComposerDraftStore((s) =>
    draftId ? s.getPromotedDraftRedirect(draftId) : null,
  );
  const primary =
    target.kind === "server"
      ? target.threadRef
      : draft
        ? scopeThreadRef(draft.environmentId, draft.threadId)
        : redirect;
  const primaryKey = primary && scopedThreadKey(primary);
  const hidden = useHiddenThreadKeys();
  const saved = useThreadTileStore((state) => state.layout);
  const [drag, setDrag] = useState<{ base: TileLayout; next: TileLayout } | null>(null);
  const visible =
    saved &&
    desktop &&
    primary &&
    !hidden.has(threadKey(primary)) &&
    layoutThreads(saved).some((ref) => scopedThreadKey(ref) === primaryKey)
      ? layoutThreads(saved).reduce<TileLayout | null>(
          (tree, ref) => (tree && hidden.has(threadKey(ref)) ? removeTile(tree, ref) : tree),
          saved,
        )
      : null;
  const layout =
    visible && primary && ("direction" in visible || visible.tabs)
      ? selectTileTab(visible, primary)
      : null;
  const allGroups = layoutPanes(layout);
  const groups = allGroups.filter((pane) => !pane.collapsed);
  const collapsed = allGroups.filter((pane) => pane.collapsed);
  const threads = allGroups.flatMap(tileTabs);
  const activate = useActivateThread();
  const zoom = useThreadTileStore((state) => state.maximized);
  const maximized = groups.length > 1 && zoom;
  // Keep the original ChatView mounted through a split, including when its slot moves.
  const [mainKey, setMainKey] = useState(primaryKey);
  if (!layout && primaryKey !== mainKey) setMainKey(primaryKey);
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const tiled = !!layout;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measure the available tile area when the sidebar or window resizes
  useLayoutEffect(() => {
    const host = viewport.current;
    if (!host || !tiled) return;
    const measure = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
    };
    measure();
    return observeResize(host, measure);
  }, [tiled]);
  const geometry = layout
    ? tileCanvasGeometry(
        drag && drag.base === saved ? drag.next : layout,
        432,
        310,
        size.width,
        size.height,
      )
    : null;
  const resize = (path: string, split: number) => {
    if (!layout) return;
    setDrag(null);
    useThreadTileStore.getState().setLayout(resizeTile(layout, path, split), primary);
  };
  const onCycle = useThreadTileShortcuts({
    enabled: desktop && !background,
    active: primary,
    layout,
    geometry,
    maximized,
    resize,
    activate,
  });
  const panes = geometry?.panes ?? [{ ref: primary, rect: null }];
  const canvas =
    geometry && !maximized
      ? { minWidth: geometry.canvasWidth, minHeight: geometry.canvasHeight }
      : undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reveal the selected pane when the layout extends past the viewport
  useLayoutEffect(() => {
    if (groups.length < 2 || !primaryKey || background || maximized) return;
    const item = viewport.current?.querySelector(`[data-thread-tile="${CSS.escape(primaryKey)}"]`);
    item?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [primaryKey, background, maximized, groups.length]);
  return (
    <div className={layout ? "flex min-h-0 min-w-0 flex-1 flex-col" : "contents"}>
      <div
        ref={viewport}
        className={layout ? "flex min-h-0 min-w-0 flex-1 overflow-auto" : "contents"}
      >
        <div
          style={canvas}
          data-tile-layout={layout ? "" : undefined}
          className={layout ? "relative min-h-0 flex-1 overflow-hidden" : "contents"}
        >
          {panes.map(({ ref, rect }, index) => {
            const group = groups[index];
            const tabs = group ? tileTabs(group) : [];
            const key = tabs[0] && scopedThreadKey(tabs[0]);
            return (
              <WorkspacePane
                key={key && key !== mainKey ? key : "main"}
                tabs={tabs}
                paneCount={groups.length}
                maximized={maximized}
                onCycle={onCycle}
                source={ref}
                active={primary}
                current={!ref || scopedThreadKey(ref) === primaryKey}
                layout={layout}
                threads={threads}
                rect={maximized ? { left: 0, top: 0, width: 100, height: 100 } : rect}
                target={target}
                background={background}
                desktop={desktop}
                View={View}
              />
            );
          })}
          {layout &&
            !maximized &&
            saved &&
            geometry?.dividers.map((divider) => (
              <TileDivider
                key={divider.path}
                divider={divider}
                resize={(value, commit) => {
                  if (commit) resize(divider.path, value);
                  else setDrag({ base: saved, next: resizeTile(layout, divider.path, value) });
                }}
              />
            ))}
        </div>
      </div>
      {!maximized && collapsed.length > 0 ? (
        <div
          data-tile-actions
          className="flex shrink-0 items-center gap-1 overflow-x-auto border-t border-border bg-muted/30 px-2 py-1 [-webkit-app-region:no-drag]"
        >
          {collapsed.map((pane) => (
            <CollapsedPane key={scopedThreadKey(pane.ref)} pane={pane} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
