import useSWR from "swr";

import { fetchFearlessCapital } from "../../api/draftSeries";
import type { DraftSession } from "../../api/draftSessions";
import type { ReferenceSession } from "../../api/reference";

export function useFearlessCapital(draft: DraftSession | null, session: ReferenceSession | null) {
  return useSWR(
    draft?.seriesId && session
      ? ["fearless-capital", session.organizationId, draft.seriesId, draft.gameNumber, draft.revision]
      : null,
    () => {
      if (!draft?.seriesId || !session) throw new Error("Fearless capital context is incomplete");
      return fetchFearlessCapital(session.organizationId, draft.seriesId, draft.gameNumber, { accessToken: session.accessToken });
    },
    { dedupingInterval: 15_000, revalidateOnFocus: true, shouldRetryOnError: false },
  );
}
