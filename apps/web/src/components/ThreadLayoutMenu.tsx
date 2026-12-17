import { threadKey } from "@t3tools/client-runtime/state/entities";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  Columns3Icon,
  Grid2X2Icon,
  LayoutGridIcon,
  LayoutPanelLeftIcon,
  PanelsTopLeftIcon,
  Rows3Icon,
  SquareIcon,
  Trash2Icon,
} from "lucide-react";
import { useRef, useState } from "react";

import { threadTileShortcutLabel } from "../hooks/useThreadTileShortcuts";
import { ensureLocalApi } from "../localApi";
import { readThreadShell, useHiddenThreadKeys } from "../state/entities";
import { useConnectedEnvironmentIds } from "../state/environments";
import {
  restoreThreadLayout,
  restoreWorkspacePreset,
  useThreadLayoutLibrary,
  type SavedThreadLayout,
} from "../threadLayoutLibrary";
import { isThreadPoppedOut } from "../threadPopoutStore";
import type { TileArrangement, TileLayout } from "../threadTileLayout";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Kbd } from "./ui/kbd";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "./ui/popover";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { toastManager } from "./ui/toast";

interface ThreadLayoutMenuProps {
  layout: TileLayout | null;
  active: ScopedThreadRef;
  paneCount: number;
  onArrange: (kind: TileArrangement) => void;
  onOpen: (layout: TileLayout, active: ScopedThreadRef) => void;
  onExit: () => void;
  onCycle: (direction: "previous" | "next") => void;
}

export function ThreadLayoutMenu(props: ThreadLayoutMenuProps) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const returnFocus = useRef(true);
  const leavePane = () => {
    returnFocus.current = false;
    setOpen(false);
  };
  const label = gt`Saved layouts`;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) returnFocus.current = true;
        setOpen(next);
      }}
    >
      <SharedTooltipTrigger
        label={label}
        side="bottom"
        disabled={open}
        render={<PopoverTrigger render={<Button size="xs" variant="ghost" aria-label={label} />} />}
      >
        <LayoutGridIcon className="size-4" />
        <span className="hidden @min-[720px]/chat-header:inline">{label}</span>
      </SharedTooltipTrigger>
      <PopoverPopup width="md" align="end" padding="compact" finalFocus={() => returnFocus.current}>
        <LayoutOptions {...props} close={leavePane} />
      </PopoverPopup>
    </Popover>
  );
}

function QuickLayouts({ onArrange }: Pick<ThreadLayoutMenuProps, "onArrange">) {
  const gt = useGT();
  const choices = [
    { kind: "columns", label: gt`Columns`, Icon: Columns3Icon },
    { kind: "rows", label: gt`Rows`, Icon: Rows3Icon },
    { kind: "grid", label: gt`Grid`, Icon: Grid2X2Icon },
    { kind: "primary", label: gt`Primary + stack`, Icon: LayoutPanelLeftIcon },
  ] as const;
  return (
    <div className="flex flex-col gap-1.5 border-t border-border pt-2">
      <h3 className="text-xs font-medium text-muted-foreground">{gt`Quick layouts`}</h3>
      <div className="grid grid-cols-2 gap-1.5">
        {choices.map(({ kind, label, Icon }) => (
          <Button key={kind} variant="outline" size="xs-multiline" onClick={() => onArrange(kind)}>
            <Icon aria-hidden className="size-4" />
            <span className="min-w-0 flex-1 text-left">{label}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}

function LayoutOptions({
  layout,
  active,
  paneCount,
  onArrange,
  onOpen,
  onExit,
  onCycle,
  close,
}: ThreadLayoutMenuProps & { close: () => void }) {
  const gt = useGT();
  const [value, setValue] = useState("");
  const hidden = useHiddenThreadKeys();
  const connected = useConnectedEnvironmentIds();
  const { entries, save, remove } = useThreadLayoutLibrary();
  const trimmed = value.trim();
  const replacing = entries.some((entry) => entry.name.toLowerCase() === trimmed.toLowerCase());

  const reopen = (entry: SavedThreadLayout) => {
    // ThreadRouteView resolves drafts and older threads outside the current shell.
    const restored = restoreThreadLayout(
      entry,
      (ref) =>
        !hidden.has(threadKey(ref)) &&
        !isThreadPoppedOut(ref) &&
        connected.includes(ref.environmentId) &&
        readThreadShell(ref)?.deletedAt == null,
    );
    if (!restored) {
      toastManager.add({
        type: "warning",
        title: gt`At least two threads must be available to open this layout.`,
      });
      return;
    }
    close();
    restoreWorkspacePreset(entry, restored.layout);
    if (restored.layout !== entry.layout) {
      toastManager.add({
        type: "warning",
        title: gt`Some threads were unavailable and were skipped.`,
      });
    }
    onOpen(restored.layout, restored.active);
  };
  const confirmRemove = async (name: string) => {
    const confirmed = await settlePromise(() =>
      ensureLocalApi().dialogs.confirm(
        gt`Delete layout "${{ name }}"? Your threads will stay open.`,
        { variant: "destructive" },
      ),
    );
    if (confirmed._tag === "Success" && confirmed.value) remove(name);
  };

  return (
    <div data-tile-actions className="flex flex-col gap-2">
      <PopoverTitle>{gt`Saved layouts`}</PopoverTitle>
      {layout ? (
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (!trimmed) return;
            save(trimmed, layout, active);
            setValue("");
          }}
        >
          <div className="flex items-center gap-1.5">
            <Input
              size="compact"
              aria-label={gt`Layout name`}
              placeholder={gt`Layout name`}
              value={value}
              onValueChange={setValue}
            />
            <Button type="submit" size="compact" disabled={!trimmed}>
              {replacing ? gt`Replace` : gt`Save`}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">{gt`Saves tabs, panels, open files and terminal layout.`}</p>
        </form>
      ) : entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">{gt`Split a pane or add a tab to save a layout.`}</p>
      ) : null}
      {entries.length > 0 ? (
        <div className="max-h-[min(16rem,30dvh)] overflow-y-auto">
          {entries.map((entry) => (
            <div key={entry.name} className="flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <Button
                  variant="ghost"
                  size="compact"
                  className="w-full"
                  onClick={() => reopen(entry)}
                >
                  <PanelsTopLeftIcon />
                  <span className="flex-1 truncate text-left" dir="auto">
                    {entry.name}
                  </span>
                </Button>
              </div>
              <Button
                variant="ghost-destructive"
                size="icon-xs"
                aria-label={gt`Delete layout "${{ name: entry.name }}"`}
                onClick={() => void confirmRemove(entry.name)}
              >
                <Trash2Icon />
              </Button>
            </div>
          ))}
        </div>
      ) : null}
      {paneCount > 1 ? (
        <QuickLayouts
          onArrange={(kind) => {
            close();
            onArrange(kind);
          }}
        />
      ) : null}
      {layout ? (
        <div className="flex flex-col border-t border-border pt-1">
          {paneCount > 1 &&
            (["previous", "next"] as const).map((direction) => (
              <Button
                key={direction}
                variant="ghost"
                size="compact"
                onClick={() => {
                  close();
                  onCycle(direction);
                }}
              >
                <span className="flex-1 text-left">
                  {direction === "previous" ? gt`Previous pane` : gt`Next pane`}
                </span>
                <Kbd>{threadTileShortcutLabel(direction)}</Kbd>
              </Button>
            ))}
          <Button
            variant="ghost"
            size="compact"
            onClick={() => {
              close();
              onExit();
            }}
          >
            <SquareIcon />
            <span className="flex-1 text-left">{gt`Exit tiled view`}</span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
