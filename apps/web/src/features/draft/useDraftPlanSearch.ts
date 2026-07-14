import useSWR from "swr";

import { fetchDraftPlans } from "../../api/analytics";
import type { DraftSession } from "../../api/draftSessions";
import type { ReferenceSession } from "../../api/reference";

export function useDraftPlanSearch(draft: DraftSession | null, session: ReferenceSession | null) {
  return useSWR(
    draft && session
      ? ["draft-plan-search", session.organizationId, draft.id, draft.revision]
      : null,
    () => {
      if (!draft || !session) throw new Error("Draft plan context is incomplete");
      return fetchDraftPlans({ session, draftSessionId: draft.id });
    },
    { dedupingInterval: 30_000, revalidateOnFocus: false, shouldRetryOnError: false },
  );
}
