import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { type RefObject, useEffect, useEffectEvent, useSyncExternalStore } from "react";

import { isThreadPoppedOut } from "~/threadPopoutStore";
import { SidebarPointerSensor } from "../Sidebar.pointer";
import type { ThreadContextDropRef } from "./threadContextDrop.logic";

export const THREAD_CONTEXT_DROP_EVENT = "t3-thread-context-drop";

export function useThreadContextDrop(
  targetRef: RefObject<EventTarget | null>,
  environmentId: EnvironmentId,
  targetKey: string,
  onDrop: (refs: ReadonlyArray<ThreadContextDropRef>, isActive: () => boolean) => void,
) {
  const handleDrop = useEffectEvent(onDrop);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes the target element to thread-context drop events and marks old drops inactive
  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    let active = true;
    const listener = (event: Event) =>
      handleDrop((event as CustomEvent<ReadonlyArray<ThreadContextDropRef>>).detail, () => active);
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

let overTarget: HTMLElement | null = null;

type DragOrigin = "thread" | "pane";

function findDropTarget(
  point: { x: number; y: number },
  thread: ScopedThreadRef | undefined,
  origin: DragOrigin,
): HTMLElement | null {
  const hit = document.elementFromPoint(point.x, point.y);
  if (!hit) return null;
  // A sidebar drop on the composer attaches a reference. A pane grip only swaps panes.
  if (origin !== "pane") {
    const composer = hit.closest<HTMLElement>(`[${DROP_TARGET_ATTRIBUTE}]`);
    if (composer) return composer;
  }
  const tile = hit.closest<HTMLElement>("[data-thread-tile]");
  if (
    !tile ||
    !thread ||
    tile.dataset.threadTile === scopedThreadKey(thread) ||
    isThreadPoppedOut(thread)
  )
    return null;
  return tile.querySelector<HTMLElement>(":scope > [data-thread-tile-drop]");
}

export function moveThreadContextDrag(
  point: { x: number; y: number },
  label: { title: string; count: number },
  thread?: ScopedThreadRef,
  origin: DragOrigin = "thread",
) {
  const target = findDropTarget(point, thread, origin);
  if (target !== overTarget) {
    overTarget?.removeAttribute(DROP_OVER_ATTRIBUTE);
    if (target) {
      const swap =
        target.hasAttribute("data-thread-tile-drop") &&
        thread &&
        document.querySelector(`[data-thread-tile="${CSS.escape(scopedThreadKey(thread))}"]`);
      target.setAttribute(DROP_OVER_ATTRIBUTE, swap ? "swap" : "true");
    }
    overTarget = target;
  }
  setGhost({ x: point.x, y: point.y, ...label });
}

export function endThreadContextDrag() {
  overTarget?.removeAttribute(DROP_OVER_ATTRIBUTE);
  overTarget = null;
  setGhost(null);
}

export function dropThreadContext(
  point: { x: number; y: number },
  threads: ReadonlyArray<ThreadContextDropRef>,
  origin: DragOrigin = "thread",
): boolean {
  const target = findDropTarget(point, threads.length === 1 ? threads[0] : undefined, origin);
  if (!target || threads.length === 0) return false;
  target.dispatchEvent(new CustomEvent(THREAD_CONTEXT_DROP_EVENT, { detail: threads }));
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
