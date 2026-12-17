import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { type RefObject, useEffect, useEffectEvent, useSyncExternalStore } from "react";

import { isThreadPoppedOut } from "~/threadPopoutStore";
import type { TileDropEdge } from "~/threadTileLayout";
import { SidebarPointerSensor } from "../Sidebar.pointer";
import type { ThreadContextDropRef } from "./threadContextDrop.logic";

export const THREAD_CONTEXT_DROP_EVENT = "t3-thread-context-drop";

export type DragOrigin = "thread" | "pane" | "tab";

interface ThreadDrop {
  readonly threads: ReadonlyArray<ThreadContextDropRef>;
  readonly zone: TileDropEdge;
  readonly origin: DragOrigin;
  readonly index?: number;
}

export function useThreadContextDrop(
  targetRef: RefObject<EventTarget | null>,
  environmentId: EnvironmentId,
  targetKey: string,
  onDrop: (
    refs: ReadonlyArray<ThreadContextDropRef>,
    isActive: () => boolean,
    zone: TileDropEdge,
    origin: DragOrigin,
    index?: number,
  ) => void,
) {
  const handleDrop = useEffectEvent(onDrop);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes the target element to thread-context drop events and marks old drops inactive
  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    let active = true;
    const listener = (event: Event) => {
      const { threads, zone, origin, index } = (event as CustomEvent<ThreadDrop>).detail;
      handleDrop(threads, () => active, zone, origin, index);
    };
    target.addEventListener(THREAD_CONTEXT_DROP_EVENT, listener);
    return () => {
      active = false;
      target.removeEventListener(THREAD_CONTEXT_DROP_EVENT, listener);
    };
  }, [
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A new environment or target ends the previous listener, so isActive reports false to drops still in flight for it.
    environmentId,
    targetKey,
    targetRef,
  ]);
}

const DROP_TARGET_ATTRIBUTE = "data-thread-context-drop";
const DROP_OVER_ATTRIBUTE = "data-thread-context-over";

export interface ThreadContextDragGhost {
  readonly x: number;
  readonly y: number;
  readonly title: string;
  readonly count: number;
}

let ghost: ThreadContextDragGhost | null = null;
const listeners = new Set<() => void>();

function setGhost(next: ThreadContextDragGhost | null) {
  if (ghost === next) return;
  if (!next || !ghost) document.documentElement.toggleAttribute("data-thread-dragging", !!next);
  ghost = next;
  for (const listener of listeners) listener();
}

export function useThreadContextDragGhost(): ThreadContextDragGhost | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => ghost,
    () => null,
  );
}

type Point = { x: number; y: number };
type DropTarget = {
  element: HTMLElement;
  zone: TileDropEdge;
  slot?: { marker: HTMLElement; side: "before" | "after"; index: number };
};
let overTarget: DropTarget | null = null;

function dropZone(point: Point, bounds: DOMRect): TileDropEdge {
  const x = (point.x - bounds.left) / bounds.width;
  const y = (point.y - bounds.top) / bounds.height;
  const horizontal = Math.min(x, 1 - x);
  const vertical = Math.min(y, 1 - y);
  if (Math.min(horizontal, vertical) >= 0.2) return "center";
  if (horizontal < vertical) return x < 0.5 ? "left" : "right";
  return y < 0.5 ? "top" : "bottom";
}

function insertionSlot(strip: HTMLElement, x: number): DropTarget["slot"] {
  const items = strip.querySelectorAll<HTMLElement>(":scope > [role=presentation]");
  for (const [index, marker] of items.entries()) {
    const rect = marker.getBoundingClientRect();
    if (x < rect.left + rect.width / 2) return { marker, side: "before", index };
  }
  const marker = items[items.length - 1];
  if (marker) return { marker, side: "after", index: items.length };
}

function findDropTarget(
  point: Point,
  thread: ScopedThreadRef | undefined,
  origin: DragOrigin,
): DropTarget | null {
  const hit = document.elementFromPoint(point.x, point.y);
  if (!hit) return null;
  // The composer claims sidebar references, even inside the bottom split zone.
  if (origin === "thread") {
    const composer = hit.closest<HTMLElement>(`[${DROP_TARGET_ATTRIBUTE}]`);
    if (composer) return { element: composer, zone: "center" };
  }
  const host = hit.closest<HTMLElement>("[data-thread-tile], [data-tile-drop-host]");
  if (!host || !thread || isThreadPoppedOut(thread)) return null;
  const element = host.querySelector<HTMLElement>(":scope > [data-thread-tile-drop]");
  if (!element) return null;
  const key = scopedThreadKey(thread);
  if (origin === "tab") {
    const strip = hit.closest<HTMLElement>("[data-thread-tab-strip]");
    const slot = strip && insertionSlot(strip, point.x);
    if (slot) return { element, zone: "center", slot };
  } else if (element.dataset.threadTileDrop === key) return null;
  // The single-thread host uses display:contents. Its overlay fills the positioned sidebar inset.
  const tiled = host.hasAttribute("data-thread-tile");
  const frame = tiled ? host : host.closest('[data-slot="sidebar-inset"]');
  if (!frame) return null;
  const zone = dropZone(point, frame.getBoundingClientRect());
  if (
    zone === "center" &&
    (!tiled || (origin === "tab" && host.querySelector(`[data-thread-tab="${CSS.escape(key)}"]`)))
  )
    return null;
  return { element, zone };
}

function clearPreview() {
  (overTarget?.slot?.marker ?? overTarget?.element)?.removeAttribute(DROP_OVER_ATTRIBUTE);
  overTarget = null;
}

export function moveThreadContextDrag(
  point: Point,
  label: { title: string; count: number },
  thread?: ScopedThreadRef,
  origin: DragOrigin = "thread",
) {
  const target = findDropTarget(point, thread, origin);
  if (
    target?.element !== overTarget?.element ||
    target?.zone !== overTarget?.zone ||
    target?.slot?.marker !== overTarget?.slot?.marker ||
    target?.slot?.side !== overTarget?.slot?.side
  ) {
    clearPreview();
    if (target?.slot) {
      target.slot.marker.setAttribute(DROP_OVER_ATTRIBUTE, target.slot.side);
    } else if (target && origin === "tab" && target.zone === "center") {
      target.element.setAttribute(DROP_OVER_ATTRIBUTE, "tab");
    } else if (target) {
      const tile = target.element.hasAttribute("data-thread-tile-drop");
      const key = thread && CSS.escape(scopedThreadKey(thread));
      const incoming =
        tile &&
        target.zone === "center" &&
        key &&
        document.querySelector(`[data-thread-tile="${key}"], [data-thread-tab="${key}"]`);
      const swap = incoming && !target.element.parentElement?.contains(incoming);
      target.element.setAttribute(DROP_OVER_ATTRIBUTE, swap ? "swap" : tile ? target.zone : "true");
    }
    overTarget = target;
  }
  setGhost({ x: point.x, y: point.y, ...label });
}

export function endThreadContextDrag() {
  clearPreview();
  setGhost(null);
}

export function dropThreadContext(
  point: Point,
  threads: ReadonlyArray<ThreadContextDropRef>,
  origin: DragOrigin = "thread",
): boolean {
  const target = findDropTarget(point, threads.length === 1 ? threads[0] : undefined, origin);
  if (!target || threads.length === 0) return false;
  target.element.dispatchEvent(
    new CustomEvent<ThreadDrop>(THREAD_CONTEXT_DROP_EVENT, {
      detail: {
        threads,
        zone: target.zone,
        origin,
        ...(target.slot && { index: target.slot.index }),
      },
    }),
  );
  return true;
}

export function threadContextDropTargetProps() {
  return { [DROP_TARGET_ATTRIBUTE]: "true" } as const;
}

export function startThreadDrag(
  event: PointerEvent,
  thread: ScopedThreadRef,
  title: string,
  origin: DragOrigin,
  onStart: () => void,
) {
  return new SidebarPointerSensor({
    event,
    active: scopedThreadKey(thread),
    options: {
      distance: 6,
      onAttach: () => {},
      onFinish: endThreadContextDrag,
      onDrop: (point) => dropThreadContext(point, [{ ...thread, title }], origin),
    },
    onStart,
    onMove: (point) => moveThreadContextDrag(point, { title, count: 1 }, thread, origin),
    onPending: () => {},
    onAbort: () => {},
    onCancel: () => {},
    onEnd: () => {},
  });
}
