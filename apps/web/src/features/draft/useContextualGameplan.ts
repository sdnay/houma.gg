import useSWR from "swr";

import { fetchContextualGameplan } from "../../api/analytics";
import type { DraftSession } from "../../api/draftSessions";
import { fetchOfficialItemCatalog, type ReferenceSession } from "../../api/reference";
import { DATA_DRAGON_VERSION } from "../../config/dataDragon";

export function useContextualGameplan(draft: DraftSession | null, session: ReferenceSession | null) {
  const compositionComplete = Boolean(
    draft
    && draft.actions.filter((action) => action.type === "pick").length === 10
    && draft.actions.filter((action) => action.type === "pick").every((action) => action.role),
  );
  const gameplan = useSWR(
    draft && session && compositionComplete
      ? ["contextual-gameplan", session.organizationId, draft.id, draft.revision]
      : null,
    () => {
      if (!draft || !session) throw new Error("Gameplan context is incomplete");
      return fetchContextualGameplan({ session, draftSessionId: draft.id });
    },
    { dedupingInterval: 30_000, revalidateOnFocus: false, shouldRetryOnError: false },
  );
  const items = useSWR(
    compositionComplete ? ["official-item-catalog", DATA_DRAGON_VERSION, "en_US"] : null,
    () => fetchOfficialItemCatalog(),
    { dedupingInterval: 3_600_000, revalidateOnFocus: false, shouldRetryOnError: false },
  );
  return { compositionComplete, gameplan, items };
}
