import useSWR from "swr";

import { fetchOrganizationWorkspace } from "./organizations";

export function useOrganizationWorkspace(organizationId: string | null, accessToken: string | null) {
  return useSWR(
    organizationId && accessToken ? ["organization-workspace", organizationId] : null,
    () => fetchOrganizationWorkspace(organizationId!, accessToken!),
    { revalidateOnFocus: false, shouldRetryOnError: false, dedupingInterval: 60_000 },
  );
}
