import type { DraftActionType, DraftMode, Role, Side } from "@lol/domain";

import { API_BASE_URL } from "./client";

export type DraftSessionStatus = "setup" | "in_progress" | "completed" | "archived";
export type SeriesFormat = "BO1" | "BO3" | "BO5";

export interface PersistedDraftAction {
  readonly id: string;
  readonly sequence: number;
  readonly side: Side;
  readonly type: DraftActionType;
  readonly championId: number;
  readonly role: Role | null;
  readonly createdAt: string;
}

export interface DraftSession {
  readonly id: string;
  readonly name: string;
  readonly mode: DraftMode;
  readonly patch: string;
  readonly seriesFormat: SeriesFormat;
  readonly gameNumber: number;
  readonly seriesId: string | null;
  readonly blueTeam: { readonly id: string | null; readonly esportsTeamId?: string | null; readonly name: string };
  readonly redTeam: { readonly id: string | null; readonly esportsTeamId?: string | null; readonly name: string };
  readonly activeSide: Side;
  readonly firstPickSide: Side;
  readonly status: DraftSessionStatus;
  readonly revision: number;
  readonly source: "manual";
  readonly pickOrderAvailable: true;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly actions: readonly PersistedDraftAction[];
}

export interface CreateDraftSessionInput {
  readonly name: string;
  readonly mode: DraftMode;
  readonly patch: string;
  readonly seriesFormat: SeriesFormat;
  readonly gameNumber: number;
  readonly seriesId?: string | null;
  readonly blueTeamId?: string | null;
  readonly blueEsportsTeamId?: string | null;
  readonly blueTeamName: string;
  readonly redTeamId?: string | null;
  readonly redEsportsTeamId?: string | null;
  readonly redTeamName: string;
  readonly activeSide: Side;
  readonly firstPickSide: Side;
}

export interface RecordDraftActionInput {
  readonly expectedRevision: number;
  readonly side: Side;
  readonly type: DraftActionType;
  readonly championId: number;
  readonly role?: Role | null;
}

export type DraftSessionSummary = Omit<DraftSession, "actions">;

interface DraftSessionPage {
  readonly items: readonly DraftSessionSummary[];
  readonly nextCursor: string | null;
}

interface DraftRequestOptions {
  readonly accessToken: string;
  readonly baseUrl?: string;
  readonly fetchImplementation?: typeof fetch;
}

export function createDraftSession(organizationId: string, input: CreateDraftSessionInput, options: DraftRequestOptions) {
  return draftRequest<DraftSession>(`/v1/organizations/${organizationId}/draft-sessions`, options, {
    method: "POST", body: JSON.stringify(input),
  });
}

export function listDraftSessions(organizationId: string, options: DraftRequestOptions) {
  return draftRequest<DraftSessionPage>(`/v1/organizations/${organizationId}/draft-sessions?limit=50`, options);
}

export function fetchDraftSession(organizationId: string, draftSessionId: string, options: DraftRequestOptions) {
  return draftRequest<DraftSession>(`/v1/organizations/${organizationId}/draft-sessions/${draftSessionId}`, options);
}

export function recordDraftAction(
  organizationId: string, draftSessionId: string, input: RecordDraftActionInput, options: DraftRequestOptions,
) {
  return draftRequest<DraftSession>(`/v1/organizations/${organizationId}/draft-sessions/${draftSessionId}/actions`, options, {
    method: "POST", body: JSON.stringify(input),
  });
}

export function revertLastDraftAction(
  organizationId: string, draftSessionId: string, expectedRevision: number, reason: string, options: DraftRequestOptions,
) {
  return draftRequest<DraftSession>(`/v1/organizations/${organizationId}/draft-sessions/${draftSessionId}/actions/revert-last`, options, {
    method: "POST", body: JSON.stringify({ expectedRevision, reason }),
  });
}

export function updateDraftSessionStatus(
  organizationId: string,
  draftSessionId: string,
  expectedRevision: number,
  status: "in_progress" | "completed" | "archived",
  options: DraftRequestOptions,
) {
  return draftRequest<DraftSession>(`/v1/organizations/${organizationId}/draft-sessions/${draftSessionId}/status`, options, {
    method: "PATCH", body: JSON.stringify({ expectedRevision, status }),
  });
}

async function draftRequest<T>(path: string, options: DraftRequestOptions, init: RequestInit = {}): Promise<T> {
  const response = await (options.fetchImplementation ?? fetch)(`${options.baseUrl ?? API_BASE_URL}${path}`, {
    ...init,
    headers: { accept: "application/json", authorization: `Bearer ${options.accessToken}`, "content-type": "application/json", ...init.headers },
    credentials: "omit",
  });
  if (!response.ok) throw new DraftApiError(response.status, await response.json());
  return response.json() as Promise<T>;
}

export class DraftApiError extends Error {
  constructor(readonly status: number, readonly payload: unknown) {
    super(`Draft API returned ${status}`);
    this.name = "DraftApiError";
  }
}
