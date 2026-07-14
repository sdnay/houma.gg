import useSWR from "swr";

import { API_BASE_URL, fetchApiHealth } from "./client";

export type ApiReadiness = "checking" | "online" | "offline";

export function useApiReadiness(): ApiReadiness {
  const { data, error, isLoading } = useSWR(
    `${API_BASE_URL}/health/ready`,
    () => fetchApiHealth(),
    {
      dedupingInterval: 10_000,
      refreshInterval: 30_000,
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  );

  if (isLoading) return "checking";
  if (error || !data) return "offline";
  return "online";
}
