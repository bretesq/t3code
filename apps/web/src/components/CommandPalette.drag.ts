import type { ScopedThreadRef } from "@t3tools/contracts";
import { flushSync } from "react-dom";
import { dispatchCommandPalette } from "../commandPaletteStore";
import { startThreadDrag } from "./chat/threadContextDrag";

export function startPaletteThreadDrag(
  event: PointerEvent,
  thread: ScopedThreadRef,
  title: string,
) {
  if (!event.isPrimary || event.button !== 0 || event.pointerType === "touch") return;
  // The document-owned sensor must survive closing and unmounting the palette on activation.
  return startThreadDrag(event, thread, title, "thread", () => {
    flushSync(() => dispatchCommandPalette({ _tag: "SetOpen", open: false }));
  });
}
