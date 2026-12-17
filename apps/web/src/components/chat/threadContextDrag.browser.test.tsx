import "~/index.css";
import { memo, useRef } from "react";
import { describe, expect, it } from "vite-plus/test";
import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";

import { act, render } from "../../../test/render";
import { ThreadPaneTabs } from "../ThreadPaneTabs";
import { ThreadTileDropTarget } from "../ThreadTileDrag";
import {
  THREAD_CONTEXT_DROP_EVENT,
  dropThreadContext,
  endThreadContextDrag,
  moveThreadContextDrag,
  threadContextDropTargetProps,
  useThreadContextDrop,
} from "./threadContextDrag";

const ENVIRONMENT_ID = "environment-local" as EnvironmentId;

// ChatComposer is memoized and reused across thread navigation; each render's
// drop callback must write into the draft of the thread it last rendered.
const ComposerDropTarget = memo(function ComposerDropTarget({
  draftKey,
  drafts,
}: {
  draftKey: string;
  drafts: Map<string, Array<ThreadId>>;
}) {
  const targetRef = useRef<HTMLDivElement | null>(null);
  useThreadContextDrop(targetRef, ENVIRONMENT_ID, draftKey, (refs, isActive) => {
    if (!isActive()) return;
    drafts.get(draftKey)?.push(...refs.map((ref) => ref.threadId));
  });
  return (
    <div data-drop-target ref={targetRef} {...threadContextDropTargetProps()}>
      {draftKey}
    </div>
  );
});

describe("useThreadContextDrop", () => {
  it("attaches sidebar drops to a composer but swaps a dragged pane over the same composer", async () => {
    const source = { environmentId: ENVIRONMENT_ID, threadId: "source" as ThreadId };
    const destination = { environmentId: ENVIRONMENT_ID, threadId: "destination" as ThreadId };
    const drafts = new Map<string, Array<ThreadId>>([["draft", []]]);
    const opened: string[] = [];
    await using screen = await render(
      <div data-thread-tile="destination">
        <ComposerDropTarget draftKey="draft" drafts={drafts} />
        <ThreadTileDropTarget
          source={destination}
          onDrop={(ref, zone, origin) => opened.push(ref.threadId + "-" + zone + "-" + origin)}
        />
      </div>,
    );
    const rect = screen.getByText("draft").element().getBoundingClientRect();
    const point = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    dropThreadContext(point, [source]);
    expect(drafts.get("draft")).toEqual([source.threadId]);
    expect(opened).toEqual([]);

    dropThreadContext(point, [source], "pane");
    expect(drafts.get("draft")).toEqual([source.threadId]);
    expect(opened).toEqual(["source-center-pane"]);
    dropThreadContext(point, [source], "tab");
    expect(drafts.get("draft")).toEqual([source.threadId]);
    expect(opened).toEqual(["source-center-pane", "source-center-tab"]);
  });

  it("inserts tabs on the strip and splits the selected tab at its own edge", async () => {
    const source = { environmentId: ENVIRONMENT_ID, threadId: "source" as ThreadId };
    const other = { environmentId: ENVIRONMENT_ID, threadId: "other" as ThreadId };
    const drops: string[] = [];
    await using screen = await render(
      <div data-thread-tile="source" className="relative h-72 w-96">
        <ThreadPaneTabs
          tabs={[source, other]}
          selected={source}
          onSelect={() => {}}
          onClose={() => {}}
        />
        <ThreadTileDropTarget
          source={source}
          onDrop={(_, zone, origin, index) => drops.push([origin, zone, index].join("-"))}
        />
      </div>,
    );
    const tab = screen.container.querySelector('[role="tab"]')!;
    const bounds = tab.getBoundingClientRect();
    const pane = screen.container.querySelector("[data-thread-tile]")!.getBoundingClientRect();
    const start = { x: bounds.left + 5, y: bounds.top + 5 };
    const end = { x: pane.right - 8, y: start.y };
    const edge = { x: pane.left + 4, y: pane.top + pane.height / 2 };
    const drag = (type: string, point: typeof start) =>
      tab.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          pointerId: 1,
          buttons: type === "pointerup" ? 0 : 1,
          clientX: point.x,
          clientY: point.y,
        }),
      );
    drag("pointerdown", start);
    drag("pointermove", end);
    expect(screen.container.querySelector("[data-thread-context-over=after]")).not.toBeNull();
    drag("pointerup", end);
    expect(screen.container.querySelector("[data-thread-context-over]")).toBeNull();
    drag("pointerdown", start);
    drag("pointermove", end);
    drag("pointerup", edge);
    expect(drops).toEqual(["tab-center-2", "tab-left-"]);
  });

  it("splits at a single chat's edges and uses the release position after crossing zones", async () => {
    const source = { environmentId: ENVIRONMENT_ID, threadId: "source" as ThreadId };
    const destination = { environmentId: ENVIRONMENT_ID, threadId: "destination" as ThreadId };
    const drops: string[] = [];
    await using screen = await render(
      <div data-slot="sidebar-inset" className="relative h-56 w-64">
        <div data-tile-drop-host className="contents">
          <div data-testid="chat" className="size-full" />
          <ThreadTileDropTarget
            source={destination}
            onDrop={(_, zone, origin) => drops.push(origin + "-" + zone)}
          />
        </div>
      </div>,
    );
    const bounds = screen.getByTestId("chat").element().getBoundingClientRect();
    const overlay = screen.container.querySelector("[data-thread-tile-drop]")!;
    const center = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
    const left = { ...center, x: bounds.left + 1 };
    const right = { ...center, x: bounds.right - 1 };
    const top = { ...center, y: bounds.top + 1 };
    const bottom = { ...center, y: bounds.bottom - 1 };
    expect(dropThreadContext(center, [source])).toBe(false);
    expect(dropThreadContext(left, [destination])).toBe(false);
    expect(dropThreadContext(top, [source, destination])).toBe(false);
    const ghost = { title: "thread", count: 1 };
    try {
      moveThreadContextDrag(left, ghost, source);
      expect(overlay.getAttribute("data-thread-context-over")).toBe("left");
      moveThreadContextDrag(top, ghost, source);
      expect(overlay.getAttribute("data-thread-context-over")).toBe("top");
      dropThreadContext(right, [source]);
    } finally {
      endThreadContextDrag();
    }
    expect(overlay.hasAttribute("data-thread-context-over")).toBe(false);
    dropThreadContext(bottom, [source]);
    expect(drops).toEqual(["thread-right", "thread-bottom"]);
  });

  it("drops into the last rendered thread's draft when the memoized target is reused", async () => {
    const drafts = new Map<string, Array<ThreadId>>([
      ["thread-a", []],
      ["thread-b", []],
    ]);

    await using screen = await render(<ComposerDropTarget draftKey="thread-a" drafts={drafts} />);
    await screen.rerender(<ComposerDropTarget draftKey="thread-b" drafts={drafts} />);

    const dropped: ScopedThreadRef = {
      environmentId: ENVIRONMENT_ID,
      threadId: "thread-dropped" as ThreadId,
    };
    const target = screen.container.querySelector("[data-drop-target]");
    expect(target).not.toBeNull();
    await act(() => {
      target!.dispatchEvent(
        new CustomEvent(THREAD_CONTEXT_DROP_EVENT, {
          detail: { threads: [dropped], zone: "center", origin: "thread" },
        }),
      );
    });

    expect(drafts.get("thread-b")).toEqual(["thread-dropped"]);
    expect(drafts.get("thread-a")).toEqual([]);
  });
});
