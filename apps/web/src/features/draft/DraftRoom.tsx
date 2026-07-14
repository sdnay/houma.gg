import { useMemo } from "react";

import { LoaderCircle, RefreshCw, ShieldAlert } from "lucide-react";

import { nextStandardDraftTurn, type DraftSlot, type Side } from "@lol/domain";
import type { CreateDraftSessionInput, DraftSession, DraftSessionSummary, RecordDraftActionInput } from "../../api/draftSessions";
import type { ReferenceSession } from "../../api/reference";
import type { OrganizationTeam } from "../../api/organizations";
import type { CreateDraftSeriesInput, DraftSeries } from "../../api/draftSeries";
import { recordFearlessGameResult } from "../../api/draftSeries";

import {
  blueBans,
  blueSlots,
  draftPlans,
  evidence,
  modelFactors,
  predictions,
  redBans,
  redSlots,
} from "../../data/draft";
import { DraftBoard } from "./DraftBoard";
import { DraftActionComposer } from "./DraftActionComposer";
import { DraftSessionControls } from "./DraftSessionControls";
import { DraftMatchupContext } from "./DraftMatchupContext";
import { DraftLifecycleControls } from "./DraftLifecycleControls";
import { IntelligencePanel, type InspectorTab } from "./IntelligencePanel";
import { RecommendationPlans } from "./RecommendationPlans";
import { useChampionCatalog } from "../champions/useChampionCatalog";
import { useDraftIntelligence } from "./useDraftIntelligence";
import { FearlessCapital } from "./FearlessCapital";
import { useFearlessCapital } from "./useFearlessCapital";
import { useDraftPlanSearch } from "./useDraftPlanSearch";
import { ConnectedDraftPlans } from "./ConnectedDraftPlans";
import { FearlessStrategyPanel } from "./FearlessStrategyPanel";
import { useContextualGameplan } from "./useContextualGameplan";
import { ContextualGameplanPanel } from "./ContextualGameplanPanel";
import { usePatchRegistry } from "./usePatchRegistry";

interface DraftRoomProps {
  readonly selectedPlanId: string;
  readonly onPlanSelect: (planId: string) => void;
  readonly inspectorTab: InspectorTab;
  readonly onInspectorTabChange: (tab: InspectorTab) => void;
  readonly isSimulating: boolean;
  readonly simulationRevision: number;
  readonly onRunSimulation: () => void;
  readonly persistedSession: DraftSession | null;
  readonly sessionState: "demo" | "loading" | "error" | "empty" | "connected";
  readonly referenceSession: ReferenceSession | null;
  readonly sessions: readonly DraftSessionSummary[];
  readonly selectedSessionId: string | null;
  readonly onSessionSelect: (id: string) => void;
  readonly onSessionCreate: (input: CreateDraftSessionInput) => Promise<unknown>;
  readonly onDraftAction: (input: RecordDraftActionInput) => Promise<unknown>;
  readonly onDraftRevert: (expectedRevision: number, reason: string) => Promise<unknown>;
  readonly organizationTeams: readonly OrganizationTeam[];
  readonly organizationName: string;
  readonly series: readonly DraftSeries[];
  readonly onSeriesCreate: (input: CreateDraftSeriesInput) => Promise<DraftSeries>;
  readonly onDraftStatusChange: (expectedRevision: number, status: "completed" | "archived") => Promise<unknown>;
}

export function DraftRoom({
  selectedPlanId,
  onPlanSelect,
  inspectorTab,
  onInspectorTabChange,
  isSimulating,
  simulationRevision,
  onRunSimulation,
  persistedSession,
  sessionState,
  referenceSession,
  sessions,
  selectedSessionId,
  onSessionSelect,
  onSessionCreate,
  onDraftAction,
  onDraftRevert,
  organizationTeams,
  organizationName,
  series,
  onSeriesCreate,
  onDraftStatusChange,
}: DraftRoomProps) {
  const catalog = useChampionCatalog(referenceSession);
  const patchRegistry = usePatchRegistry(referenceSession);
  const fearlessCapital = useFearlessCapital(persistedSession, referenceSession);
  const planSearch = useDraftPlanSearch(persistedSession, referenceSession);
  const contextualGameplan = useContextualGameplan(persistedSession, referenceSession);
  const fearlessUnavailableIds = useMemo(
    () => fearlessCapital.data?.consumedChampions.map((champion) => champion.championId) ?? [],
    [fearlessCapital.data?.consumedChampions],
  );
  const fearlessUnavailableSet = useMemo(() => new Set(fearlessUnavailableIds), [fearlessUnavailableIds]);
  const intelligence = useDraftIntelligence({
    draft: persistedSession,
    session: referenceSession,
    champions: catalog.data?.champions,
    championsLoading: catalog.isLoading,
    championsError: catalog.error,
    unavailableChampionIds: fearlessUnavailableIds,
  });
  const persistedBoard = persistedSession && catalog.data
    ? buildPersistedBoard(persistedSession, new Map(catalog.data.champions.map((champion) => [champion.championId, champion.name])))
    : null;
  const board = persistedBoard ?? {
    blueTeam: "Karmine Corp", redTeam: "G2 Esports", blueSlots, redSlots, blueBans, redBans, patch: "16.13",
  };
  const renderDraftWorkspace = persistedSession !== null || sessionState === "demo";

  return (
    <main className="workspace">
      <DraftSessionControls
        sessions={sessions}
        selectedId={selectedSessionId}
        enabled={referenceSession !== null}
        referenceSession={referenceSession}
        teams={organizationTeams}
        organizationName={organizationName}
        series={series}
        patches={patchRegistry.data ?? []}
        patchesLoading={patchRegistry.isLoading}
        onSelect={onSessionSelect}
        onCreate={onSessionCreate}
        onCreateSeries={onSeriesCreate}
      />
      {persistedSession && referenceSession ? <DraftMatchupContext draft={persistedSession} session={referenceSession} /> : null}
      {sessionState === "demo" ? <div className="workspace-data-state workspace-data-state--demo" role="status"><ShieldAlert aria-hidden="true" /><span>Preview data only. Sign in to open a club draft.</span></div> : null}
      {renderDraftWorkspace ? <>
      <div className="workspace__tabs">
        <div className="draft-command-title">
          <strong>{persistedSession ? "Draft board" : "Draft preview"}</strong>
          <span>{persistedSession ? `${persistedSession.mode} · recommendations update with every action` : "Explore the coaching workspace"}</span>
        </div>
        <button
          className="simulation-button"
          type="button"
          onClick={persistedSession ? () => void planSearch.mutate() : onRunSimulation}
          disabled={persistedSession ? planSearch.isLoading : isSimulating}
          title={persistedSession ? "Recompute plans from the current draft revision" : undefined}
        >
          <RefreshCw className={isSimulating || planSearch.isLoading ? "spin" : undefined} aria-hidden="true" />
          {persistedSession ? (planSearch.isLoading ? "Updating..." : "Update recommendations") : isSimulating ? "Updating..." : "Update preview"}
        </button>
      </div>

      <div className="workspace__grid">
        <div className="workspace__main">
          {persistedSession?.seriesId ? (
            <>
              <FearlessCapital
                data={fearlessCapital.data}
                champions={catalog.data?.champions ?? []}
                loading={fearlessCapital.isLoading}
                error={fearlessCapital.error}
                currentGame={persistedSession}
                onRecordResult={async (winnerTeam) => {
                  if (!referenceSession || !persistedSession.seriesId) throw new Error("Fearless result context is incomplete");
                  await recordFearlessGameResult(
                    referenceSession.organizationId,
                    persistedSession.seriesId,
                    { draftSessionId: persistedSession.id, gameNumber: persistedSession.gameNumber, winnerTeam },
                    { accessToken: referenceSession.accessToken },
                  );
                  await fearlessCapital.mutate();
                }}
              />
              {fearlessCapital.data && referenceSession ? (
                <details className="draft-support-panel">
                  <summary>Series planning</summary>
                  <FearlessStrategyPanel
                    key={`${persistedSession.seriesId}-${persistedSession.gameNumber}`}
                    draft={persistedSession}
                    capital={fearlessCapital.data}
                    session={referenceSession}
                    champions={catalog.data?.champions ?? []}
                  />
                </details>
              ) : null}
            </>
          ) : null}
          {persistedSession ? <DraftLifecycleControls session={persistedSession} onStatusChange={onDraftStatusChange} /> : null}
          {persistedSession && catalog.data ? (
            <DraftActionComposer key={persistedSession.id} session={persistedSession} champions={catalog.data.champions} unavailableChampionIds={fearlessUnavailableSet} onRecord={onDraftAction} onRevert={onDraftRevert} />
          ) : null}
          <DraftBoard
            blueTeam={board.blueTeam}
            redTeam={board.redTeam}
            blueSlots={board.blueSlots}
            redSlots={board.redSlots}
            blueBans={board.blueBans}
            redBans={board.redBans}
            patch={board.patch}
          />
          {persistedSession ? (
            <>
              <ConnectedDraftPlans
                data={planSearch.data}
                error={planSearch.error}
                loading={planSearch.isLoading}
                champions={catalog.data?.champions ?? []}
                selectedPlanId={selectedPlanId}
                onSelect={onPlanSelect}
              />
              {contextualGameplan.compositionComplete ? (
                <ContextualGameplanPanel
                  data={contextualGameplan.gameplan.data}
                  error={contextualGameplan.gameplan.error ?? contextualGameplan.items.error}
                  loading={contextualGameplan.gameplan.isLoading || contextualGameplan.items.isLoading}
                  champions={catalog.data?.champions ?? []}
                  items={contextualGameplan.items.data ?? []}
                />
              ) : null}
            </>
          ) : (
            <RecommendationPlans plans={draftPlans} selectedPlanId={selectedPlanId} onSelect={onPlanSelect} />
          )}
        </div>
        <IntelligencePanel
          tab={inspectorTab}
          onTabChange={onInspectorTabChange}
          predictions={persistedSession ? intelligence.predictions : predictions}
          factors={persistedSession ? intelligence.factors : modelFactors}
          evidence={persistedSession ? intelligence.evidence : evidence}
          simulationRevision={simulationRevision}
          status={persistedSession ? intelligence.status : "demo"}
          message={persistedSession ? intelligence.message : "Demonstration predictions are not connected to organization data."}
          nextTurn={persistedSession ? intelligence.nextTurn : null}
          candidateCount={persistedSession ? intelligence.candidateCount : 23}
        />
      </div>
      </> : sessionState === "loading" || sessionState === "error" || sessionState === "empty"
        ? <DraftWorkspaceState state={sessionState} />
        : null}
    </main>
  );
}

function DraftWorkspaceState({ state }: { readonly state: Exclude<DraftRoomProps["sessionState"], "connected" | "demo"> }) {
  const label = state === "loading"
    ? "Loading organization workspace"
    : state === "error"
      ? "Draft data unavailable"
      : "Ready for the next draft";

  return (
    <section className={`draft-workspace-state draft-workspace-state--${state}`} aria-live="polite">
      {state === "loading" ? <LoaderCircle className="spin" aria-hidden="true" /> : <ShieldAlert aria-hidden="true" />}
      <h1>{label}</h1>
      {state === "empty" ? <p>Choose an opponent above. The club, patch and default draft settings are already prepared.</p> : null}
    </section>
  );
}

function buildPersistedBoard(session: DraftSession, championNames: ReadonlyMap<number, string>) {
  const picks = (side: Side) => session.actions.filter((action) => action.side === side && action.type === "pick");
  const bans = (side: Side) => session.actions
    .filter((action) => action.side === side && action.type === "ban")
    .map((action) => championNames.get(action.championId) ?? `Champion ${action.championId}`);
  const nextTurn = nextStandardDraftTurn(session.actions.length, session.firstPickSide);
  const slots = (side: Side): DraftSlot[] => {
    const sidePicks = picks(side);
    return Array.from({ length: 5 }, (_, index) => {
      const action = sidePicks[index];
      if (action) {
        const selection = { index: index + 1, champion: championNames.get(action.championId) ?? `Champion ${action.championId}`, status: "locked" as const };
        return action.role ? { ...selection, role: action.role } : selection;
      }
      return { index: index + 1, status: nextTurn?.side === side && nextTurn.type === "pick" && index === sidePicks.length ? "active" : "pending" };
    });
  };
  return {
    blueTeam: session.blueTeam.name, redTeam: session.redTeam.name,
    blueSlots: slots("blue"), redSlots: slots("red"), blueBans: bans("blue"), redBans: bans("red"), patch: session.patch,
  };
}
