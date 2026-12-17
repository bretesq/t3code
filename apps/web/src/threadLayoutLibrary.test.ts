import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { restoreThreadLayout, useThreadLayoutLibrary } from "./threadLayoutLibrary";
import { defaultLayout, resizeTile, splitTile } from "./threadTileLayout";

const local = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("main"));
const remote = scopeThreadRef(EnvironmentId.make("remote"), local.threadId);
const draft = scopeThreadRef(local.environmentId, ThreadId.make("draft"));

it("restores only valid named layouts and never overwrites the active snapshot when pruning unavailable threads", async () => {
  const { save, remove } = useThreadLayoutLibrary.getState();
  const pair = resizeTile(defaultLayout([local, remote])!, "", 60);
  const triple = splitTile(pair, remote, "below", draft);
  save("Review", pair, local);
  save("  REVIEW  ", triple, remote);
  const { storage, name } = useThreadLayoutLibrary.persist.getOptions();
  const persisted = (await storage!.getItem(name!))!;
  remove("REVIEW");
  expect(useThreadLayoutLibrary.getState().entries).toEqual([]);
  await storage!.setItem(name!, persisted);
  await useThreadLayoutLibrary.persist.rehydrate();
  const hydrated = useThreadLayoutLibrary.getState().entries;
  await storage!.setItem(name!, {
    ...persisted,
    state: {
      entries: [
        ...hydrated,
        { name: "review", layout: pair },
        { name: "Broken", layout: { ...triple, split: -1 } },
        { name: "Single", layout: { ref: draft } },
        null,
      ],
    },
  });
  await useThreadLayoutLibrary.persist.rehydrate();
  const { entries } = useThreadLayoutLibrary.getState();
  expect(entries.map(({ name }) => name)).toEqual(["REVIEW"]);
  const saved = entries[0]!;
  expect(restoreThreadLayout(saved, (ref) => ref.environmentId === local.environmentId)).toEqual({
    layout: resizeTile(defaultLayout([local, draft])!, "", 60),
    active: local,
  });
  expect(restoreThreadLayout(saved, (ref) => ref.threadId === draft.threadId)).toBeNull();
  expect(restoreThreadLayout(saved, () => true)).toEqual({ layout: triple, active: remote });
  remove("REVIEW");
});
