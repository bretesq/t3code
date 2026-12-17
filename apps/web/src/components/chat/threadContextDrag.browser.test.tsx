import { memo, useRef } from "react";
import { describe, expect, it } from "vite-plus/test";
import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";

import { act, render } from "../../../test/render";
import { ThreadTileDropTarget } from "../ThreadTileDrag";
import {
  THREAD_CONTEXT_DROP_EVENT,
  dropThreadContext,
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
    const opened: ScopedThreadRef[] = [];
    await using screen = await render(
      <div data-thread-tile="destination">
        <ComposerDropTarget draftKey="draft" drafts={drafts} />
        <ThreadTileDropTarget source={destination} onDrop={(ref) => opened.push(ref)} />
      </div>,
    );
    const rect = screen.getByText("draft").element().getBoundingClientRect();
    const point = { x: rect.left + 1, y: rect.top + 1 };
    dropThreadContext(point, [source]);
    expect(drafts.get("draft")).toEqual([source.threadId]);
    expect(opened).toEqual([]);

    dropThreadContext(point, [source], "pane");
    expect(drafts.get("draft")).toEqual([source.threadId]);
    expect(opened).toEqual([source]);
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
      target!.dispatchEvent(new CustomEvent(THREAD_CONTEXT_DROP_EVENT, { detail: [dropped] }));
    });

    expect(drafts.get("thread-b")).toEqual(["thread-dropped"]);
    expect(drafts.get("thread-a")).toEqual([]);
  });
});
