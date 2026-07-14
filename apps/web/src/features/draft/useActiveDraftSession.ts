import { useState } from "react";
import useSWR from "swr";

import {
  createDraftSession,
  fetchDraftSession,
  listDraftSessions,
  recordDraftAction,
  revertLastDraftAction,
  updateDraftSessionStatus,
  type CreateDraftSessionInput,
  type RecordDraftActionInput,
} from "../../api/draftSessions";
import { createDraftSeries, listDraftSeries, type CreateDraftSeriesInput } from "../../api/draftSeries";

interface ActiveDraftSessionOptions {
  readonly organizationId: string | null;
  readonly accessToken: string | null;
}

export function useActiveDraftSession({ organizationId, accessToken }: ActiveDraftSessionOptions) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const requestOptions = organizationId && accessToken ? { organizationId, accessToken } : null;
  const list = useSWR(
    requestOptions ? ["draft-sessions", requestOptions.organizationId] : null,
    () => listDraftSessions(requestOptions!.organizationId, { accessToken: requestOptions!.accessToken }),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  const series = useSWR(
    requestOptions ? ["draft-series", requestOptions.organizationId] : null,
    () => listDraftSeries(requestOptions!.organizationId, { accessToken: requestOptions!.accessToken }),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  const latestId = list.data?.items[0]?.id ?? null;
  const activeId = selectedId && list.data?.items.some((session) => session.id === selectedId) ? selectedId : latestId;
  const detail = useSWR(
    requestOptions && activeId ? ["draft-session", requestOptions.organizationId, activeId] : null,
    () => fetchDraftSession(requestOptions!.organizationId, activeId!, { accessToken: requestOptions!.accessToken }),
    { revalidateOnFocus: true, shouldRetryOnError: false, refreshInterval: 5_000 },
  );

  const create = async (input: CreateDraftSessionInput) => {
    if (!requestOptions) throw new Error("Authentication is required");
    const created = await createDraftSession(requestOptions.organizationId, input, { accessToken: requestOptions.accessToken });
    setSelectedId(created.id);
    await list.mutate();
    return created;
  };

  const createSeries = async (input: CreateDraftSeriesInput) => {
    if (!requestOptions) throw new Error("Authentication is required");
    const created = await createDraftSeries(requestOptions.organizationId, input, { accessToken: requestOptions.accessToken });
    await series.mutate();
    return created;
  };

  const record = async (input: RecordDraftActionInput) => {
    if (!requestOptions || !activeId) throw new Error("An authenticated draft session is required");
    try {
      const updated = await recordDraftAction(requestOptions.organizationId, activeId, input, { accessToken: requestOptions.accessToken });
      await detail.mutate(updated, { revalidate: false });
      return updated;
    } catch (cause) {
      await detail.mutate();
      throw cause;
    }
  };

  const revert = async (expectedRevision: number, reason: string) => {
    if (!requestOptions || !activeId) throw new Error("An authenticated draft session is required");
    try {
      const updated = await revertLastDraftAction(requestOptions.organizationId, activeId, expectedRevision, reason, { accessToken: requestOptions.accessToken });
      await detail.mutate(updated, { revalidate: false });
      return updated;
    } catch (cause) {
      await detail.mutate();
      throw cause;
    }
  };

  const updateStatus = async (expectedRevision: number, status: "completed" | "archived") => {
    if (!requestOptions || !activeId) throw new Error("An authenticated draft session is required");
    try {
      const updated = await updateDraftSessionStatus(requestOptions.organizationId, activeId, expectedRevision, status, { accessToken: requestOptions.accessToken });
      await detail.mutate(updated, { revalidate: false });
      await list.mutate();
      return updated;
    } catch (cause) {
      await detail.mutate();
      throw cause;
    }
  };

  return {
    sessions: list.data?.items ?? [],
    series: series.data ?? [],
    session: detail.data ?? null,
    selectedId: activeId,
    selectSession: setSelectedId,
    create,
    createSeries,
    record,
    revert,
    updateStatus,
    isLoading: Boolean(requestOptions) && (list.isLoading || (Boolean(activeId) && detail.isLoading)),
    error: list.error ?? series.error ?? detail.error ?? null,
    hasNoSessions: Boolean(requestOptions && list.data && list.data.items.length === 0),
    mutate: detail.mutate,
  };
}
