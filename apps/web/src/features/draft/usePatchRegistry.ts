import useSWR from "swr";

import { fetchPatchRegistry, type ReferenceSession } from "../../api/reference";

export function usePatchRegistry(session: ReferenceSession | null) {
  return useSWR(
    session ? ["patch-registry", session.organizationId] : null,
    () => {
      if (!session) throw new Error("Patch registry requires an authenticated organization");
      return fetchPatchRegistry({ session });
    },
    {
      dedupingInterval: 300_000,
      revalidateOnFocus: false,
      shouldRetryOnError: false,
    },
  );
}
