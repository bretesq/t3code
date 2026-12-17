import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { THREAD_STATUS_TEXT } from "@t3tools/client-runtime/state/thread-activity-announcement";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { msg, useGT, useMessages } from "gt-react";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotDashedIcon,
  MessageCircleQuestionIcon,
  ShieldQuestionIcon,
  UnplugIcon,
  UserRoundIcon,
  XIcon,
} from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import { useComposerDraftStore } from "~/composerDraftStore";
import { cn } from "~/lib/utils";
import { environmentThreadShells } from "~/state/threads";
import { textDirection } from "~/textDirection";
import { useUiStateStore } from "~/uiStateStore";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";
import { resolveThreadLastVisitedAt } from "./Sidebar.logic";
import { useThreadTileDrag } from "./ThreadTileDrag";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

const activity = {
  approval: [THREAD_STATUS_TEXT.approval, ShieldQuestionIcon, "text-warning-foreground"],
  input: [
    THREAD_STATUS_TEXT.input,
    MessageCircleQuestionIcon,
    "text-indigo-600 dark:text-indigo-300",
  ],
  request: [msg("Guest Request"), UserRoundIcon, "text-guest-foreground"],
  working: [THREAD_STATUS_TEXT.working, CircleDashedIcon, "text-info-foreground"],
  preparing: [msg("Setting up"), CircleDashedIcon, "text-info-foreground"],
  waiting: [msg("Waiting"), CircleDotDashedIcon, "text-muted-foreground"],
  done: [THREAD_STATUS_TEXT.done, CircleCheckIcon, "text-success-foreground"],
  failed: [THREAD_STATUS_TEXT.failed, CircleAlertIcon, "text-error-foreground"],
  limited: [
    msg({ context: "thread status: usage limited" })`Limited`,
    CircleAlertIcon,
    "text-warning-foreground",
  ],
  connecting: [msg("Connecting"), UnplugIcon, "text-muted-foreground"],
  reconnecting: [msg("Reconnecting"), UnplugIcon, "text-muted-foreground"],
  offline: [msg("Offline"), UnplugIcon, "text-muted-foreground"],
} as const;

function usePaneActivity(source: ScopedThreadRef) {
  const m = useMessages();
  const key = scopedThreadKey(source);
  const localVisit = useUiStateStore((state) => state.threadLastVisitedAtById[key]);
  const status = useAtomValue(environmentThreadShells.threadShellAtom(source), (shell) => {
    if (!shell) return null;
    const thread = {
      ...shell,
      lastVisitedAt: resolveThreadLastVisitedAt(shell.lastVisitedAt, localVisit),
    };
    const state = resolveThreadListRowStatus(thread);
    if (state !== "ready") return state;
    return hasUnseenCompletion(thread) ? "done" : null;
  });
  if (status === null) return null;
  const [message, Icon, color] = activity[status];
  return {
    label: m(message),
    icon: <Icon aria-hidden className={cn("size-3.5 shrink-0", color)} />,
  };
}

export function ThreadPaneActivity({ source }: { source: ScopedThreadRef }) {
  const status = usePaneActivity(source);
  if (!status) return null;
  return (
    <SharedTooltipTrigger
      render={
        <span
          role="img"
          aria-label={status.label}
          className="inline-flex shrink-0 items-center px-1"
        />
      }
      label={status.label}
      side="bottom"
    >
      {status.icon}
    </SharedTooltipTrigger>
  );
}

interface ThreadPaneTabsProps {
  tabs: readonly ScopedThreadRef[];
  selected: ScopedThreadRef;
  onSelect: (ref: ScopedThreadRef) => void;
  onClose: (ref: ScopedThreadRef) => void;
}

export function usePaneTitle(source: ScopedThreadRef, active: boolean) {
  const gt = useGT();
  const name = useAtomValue(
    environmentThreadShells.threadShellAtom(source),
    (shell) => shell?.title,
  );
  const draft = useComposerDraftStore((store) => {
    if (name || active) return null;
    const id = store.getDraftIdByRef(source);
    return id && store.draftsByThreadKey[id]?.prompt.slice(0, 100).trim().split("\n", 1)[0];
  });
  return name || draft || gt`New thread`;
}

function ThreadTab({
  source,
  active,
  select,
  close,
}: {
  source: ScopedThreadRef;
  active: boolean;
  select: () => void;
  close: () => void;
}) {
  const gt = useGT();
  const status = usePaneActivity(source);
  const title = usePaneTitle(source, active);
  const startDrag = useThreadTileDrag(source, "tab", title);
  const closeLabel = gt`Close ${{ title }}`;
  return (
    <div
      role="presentation"
      className={cn(
        "relative flex min-w-24 max-w-48 shrink-0 items-center gap-1 rounded-md pr-1",
        "before:pointer-events-none before:absolute before:inset-y-0 before:w-0.5 before:rounded-full before:bg-primary before:hidden data-[thread-context-over=before]:before:-left-0.75 data-[thread-context-over=before]:before:block data-[thread-context-over=after]:before:-right-0.75 data-[thread-context-over=after]:before:block",
        active
          ? "bg-accent text-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            role="tab"
            data-thread-tab={scopedThreadKey(source)}
            aria-selected={active}
            aria-label={title}
            aria-description={status?.label}
            tabIndex={active ? 0 : -1}
            className="flex h-7 min-w-0 flex-1 touch-none cursor-grab items-center active:cursor-grabbing gap-1.5 rounded-sm pl-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            onPointerDown={startDrag}
            onClick={select}
          />
        }
        label={status ? `${title} · ${status.label}` : title}
        side="bottom"
      >
        {status?.icon}
        <span dir={textDirection(title)} className="truncate">
          {title}
        </span>
      </SharedTooltipTrigger>
      <SharedTooltipTrigger
        label={closeLabel}
        render={
          <Button
            variant="ghost-muted"
            size="icon-tiny"
            aria-label={closeLabel}
            tabIndex={active ? 0 : -1}
            onClick={close}
          />
        }
      >
        <XIcon />
      </SharedTooltipTrigger>
    </div>
  );
}

export function ThreadPaneTabs({ tabs, selected, onSelect, onClose }: ThreadPaneTabsProps) {
  const gt = useGT();
  const strip = useRef<HTMLDivElement>(null);
  const selectedKey = scopedThreadKey(selected);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the selected tab in view after a sidebar jump or keyboard switch
  useLayoutEffect(() => {
    const list = strip.current;
    const tab = list?.querySelector(
      `[data-thread-tab="${CSS.escape(selectedKey)}"]`,
    )?.parentElement;
    if (!list || !tab) return;
    const box = list.getBoundingClientRect();
    const item = tab.getBoundingClientRect();
    if (item.left < box.left) list.scrollLeft += item.left - box.left;
    else if (item.right > box.right) list.scrollLeft += item.right - box.right;
  }, [selectedKey]);
  const close = (ref: ScopedThreadRef) => {
    const doc = strip.current?.ownerDocument;
    const sibling = tabs.find((entry) => scopedThreadKey(entry) !== scopedThreadKey(ref));
    onClose(ref);
    if (!doc || !sibling) return;
    // Closing the first tab can remount the strip. Closing the penultimate one removes it.
    doc.defaultView?.requestAnimationFrame(() => {
      if (doc.activeElement !== doc.body) return;
      const key = CSS.escape(scopedThreadKey(sibling));
      const surviving = doc.querySelector(`[data-thread-tab="${key}"]`);
      const focus =
        surviving
          ?.closest('[role="tablist"]')
          ?.querySelector<HTMLElement>('[aria-selected="true"]') ??
        doc.querySelector<HTMLElement>(
          `[data-thread-tile="${key}"] [data-testid="composer-editor"]`,
        );
      focus?.focus();
    });
  };
  return (
    <div
      ref={strip}
      data-tile-actions
      data-thread-tab-strip
      role="tablist"
      aria-label={gt`Threads`}
      className={cn(
        "flex h-9 min-w-0 shrink-0 items-center gap-1 overflow-x-auto border-b border-border px-2 [scrollbar-width:thin] [-webkit-app-region:no-drag]",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
      )}
      onKeyDown={(event) => {
        if (
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.nativeEvent.isComposing
        )
          return;
        const buttons = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
        );
        const index = buttons.findIndex((button) => button === event.target);
        if (index < 0) return;
        if (event.key === "Delete" && tabs[index]) {
          event.preventDefault();
          close(tabs[index]);
          return;
        }
        const next =
          event.key === "ArrowRight"
            ? (index + 1) % tabs.length
            : event.key === "ArrowLeft"
              ? (index + tabs.length - 1) % tabs.length
              : event.key === "Home"
                ? 0
                : event.key === "End"
                  ? tabs.length - 1
                  : -1;
        const to = tabs[next];
        if (!to) return;
        event.preventDefault();
        buttons[next]?.focus();
        onSelect(to);
      }}
    >
      {tabs.map((ref) => (
        <ThreadTab
          key={scopedThreadKey(ref)}
          source={ref}
          active={scopedThreadKey(ref) === selectedKey}
          select={() => onSelect(ref)}
          close={() => close(ref)}
        />
      ))}
    </div>
  );
}
