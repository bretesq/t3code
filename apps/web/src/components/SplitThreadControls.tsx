import {
  scopedProjectKey,
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { filterSearchableThreads } from "@t3tools/client-runtime/state/thread-search";
import { AuthOrchestrationOperateScope, type ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { Columns2Icon, MessageSquareIcon, PlusIcon, Rows2Icon } from "lucide-react";
import { useState } from "react";

import { useComposerDraftStore } from "~/composerDraftStore";
import { threadTileShortcutLabel } from "~/hooks/useThreadTileShortcuts";
import { useProjects, useQuietThreadShell, useQuietThreadShells } from "~/state/entities";
import { useConnectedEnvironmentIds, useEnvironmentIdentities } from "~/state/environments";
import { useThreadSearch } from "~/state/queries";
import { useEnvironmentScope } from "~/state/session";
import { useThreadPopoutStore } from "~/threadPopoutStore";
import { threadLinkMatcher } from "./ThreadLinkPicker.logic";
import { Button } from "./ui/button";
import { Command, CommandInput, CommandItem, CommandList } from "./ui/command";
import { Kbd } from "./ui/kbd";
import { PickerRowContent } from "./ui/picker-row-content";
import { Popover, PopoverPopup, PopoverTrigger } from "./ui/popover";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

interface SplitThreadProps {
  readonly source: ScopedThreadRef;
  readonly excluded: readonly ScopedThreadRef[];
  readonly onSplit: (direction: "right" | "below" | "tab", target: ScopedThreadRef | null) => void;
}

function SplitThreadPicker({
  source,
  excluded,
  onSelect,
}: Pick<SplitThreadProps, "source" | "excluded"> & {
  onSelect: (target: ScopedThreadRef | null) => void;
}) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const threads = useQuietThreadShells();
  const projects = useProjects();
  const identities = useEnvironmentIdentities();
  const environmentNames = new Map(
    identities.map(({ environmentId, label }) => [environmentId, label]),
  );
  const connected = useConnectedEnvironmentIds();
  const search = useThreadSearch(connected, query, { titlesOnly: true });
  const popouts = useThreadPopoutStore((state) => state.popouts);
  const sourceShell = useQuietThreadShell(source);
  const draftProjectId = useComposerDraftStore(
    (state) => state.getDraftSessionByRef(source)?.projectId,
  );
  const sourceProjectId = sourceShell?.projectId ?? draftProjectId;
  const canCreate = useEnvironmentScope(source.environmentId, AuthOrchestrationOperateScope);
  const unavailable = new Set([
    scopedThreadKey(source),
    ...excluded.map(scopedThreadKey),
    ...popouts.map((popout) => popout.key),
  ]);
  const projectNames = new Map(
    projects.map((project) => [
      scopedProjectKey(scopeProjectRef(project.environmentId, project.id)),
      project.title,
    ]),
  );
  const subtitle = (
    environmentId: ScopedThreadRef["environmentId"],
    projectId: typeof sourceProjectId,
  ) => {
    const project =
      projectId && projectNames.get(scopedProjectKey(scopeProjectRef(environmentId, projectId)));
    const environment = environmentNames.get(environmentId);
    return [project, environment].filter(Boolean).join(" · ");
  };
  const matches = threadLinkMatcher(query);
  const newLabel = gt`New thread`;
  const showNew = canCreate && sourceProjectId && matches(newLabel);
  const candidates = filterSearchableThreads(threads)
    .filter((thread) => thread.deletedAt == null && connected.includes(thread.environmentId))
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .flatMap((thread) => {
      const ref = scopeThreadRef(thread.environmentId, thread.id);
      const key = scopedThreadKey(ref);
      if (unavailable.has(key)) return [];
      const description = subtitle(thread.environmentId, thread.projectId);
      const title = thread.title || gt`Untitled thread`;
      return matches(`${title} ${description}`) ? [{ key, ref, title, description }] : [];
    });
  return (
    <Command mode="none" value={query} onValueChange={setQuery} aria-label={gt`Choose a thread`}>
      <CommandInput placeholder={gt`Search threads or projects...`} />
      <CommandList className="max-h-80 overflow-y-auto">
        {showNew ? (
          <CommandItem value="new" onClick={() => onSelect(null)}>
            <PickerRowContent
              icon={<PlusIcon aria-hidden className="size-4" />}
              title={newLabel}
              description={
                <span className="truncate text-xs text-muted-foreground">
                  {subtitle(source.environmentId, sourceProjectId)}
                </span>
              }
            />
          </CommandItem>
        ) : null}
        {candidates.map(({ key, ref, title, description }) => (
          <CommandItem key={key} value={key} onClick={() => onSelect(ref)}>
            <PickerRowContent
              icon={<MessageSquareIcon aria-hidden className="size-4" />}
              title={<span className="truncate">{title}</span>}
              description={
                <span className="truncate text-xs text-muted-foreground">{description}</span>
              }
            />
          </CommandItem>
        ))}
        {!showNew && candidates.length === 0 ? (
          <div role="status" className="px-3 py-6 text-center text-sm text-muted-foreground">
            {search.isPending
              ? gt`Searching…`
              : search.failed
                ? gt`Search failed`
                : gt`No threads found`}
          </div>
        ) : null}
      </CommandList>
    </Command>
  );
}

export function SplitThreadControls({ source, excluded, onSplit }: SplitThreadProps) {
  const gt = useGT();
  const [open, setOpen] = useState<"right" | "below" | "tab" | null>(null);
  return (
    <div className="flex shrink-0 items-center gap-1 [-webkit-app-region:no-drag]">
      {(["right", "below", "tab"] as const).map((direction) => {
        const label =
          direction === "right"
            ? gt`Split right`
            : direction === "below"
              ? gt`Split below`
              : gt`Add thread tab`;
        return (
          <Popover
            key={direction}
            open={open === direction}
            onOpenChange={(next) => setOpen(next ? direction : null)}
          >
            <SharedTooltipTrigger
              label={
                <span className="inline-flex items-center gap-2">
                  {label}
                  {direction !== "tab" ? <Kbd>{threadTileShortcutLabel(direction)}</Kbd> : null}
                </span>
              }
              side="bottom"
              disabled={open === direction}
              render={
                <PopoverTrigger
                  render={
                    <Button
                      variant={direction === "tab" ? "ghost" : "outline"}
                      size="xs"
                      aria-label={label}
                      data-thread-split={direction}
                      data-split-source={scopedThreadKey(source)}
                    />
                  }
                />
              }
            >
              {direction === "tab" ? (
                <PlusIcon className="size-4" />
              ) : direction === "right" ? (
                <Columns2Icon className="size-4" />
              ) : (
                <Rows2Icon className="size-4" />
              )}
              <span
                className={
                  direction === "tab"
                    ? "hidden @min-[820px]/chat-header:inline"
                    : "hidden @min-[480px]/chat-header:inline"
                }
              >
                {label}
              </span>
            </SharedTooltipTrigger>
            <PopoverPopup width="md" align="end" padding="none" aria-label={label}>
              <SplitThreadPicker
                source={source}
                excluded={excluded}
                onSelect={(target) => {
                  setOpen(null);
                  onSplit(direction, target);
                }}
              />
            </PopoverPopup>
          </Popover>
        );
      })}
    </div>
  );
}
