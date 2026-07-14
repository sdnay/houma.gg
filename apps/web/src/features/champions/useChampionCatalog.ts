import useSWR from "swr";

import {
  fetchOfficialChampionCatalog,
  fetchPlatformChampionCatalog,
  type ReferenceSession,
} from "../../api/reference";
import { DATA_DRAGON_VERSION } from "../../config/dataDragon";

export function useChampionCatalog(session: ReferenceSession | null) {
  return useSWR(
    session
      ? ["platform-champion-catalog", session.organizationId, DATA_DRAGON_VERSION, "en_US"]
      : ["official-champion-catalog", DATA_DRAGON_VERSION, "en_US"],
    () => session
      ? fetchPlatformChampionCatalog({ session })
      : fetchOfficialChampionCatalog(DATA_DRAGON_VERSION, "en_US"),
    {
      dedupingInterval: 60_000,
      revalidateOnFocus: false,
      shouldRetryOnError: false,
    },
  );
}
