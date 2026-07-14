import { lazy, Suspense, useRef, useState } from "react";

import { LoaderCircle } from "lucide-react";
import { Navigate, Route, Routes } from "react-router";

import { useApiReadiness } from "./api/useApiReadiness";
import { useOrganizationWorkspace } from "./api/useOrganizationWorkspace";
import { AuthCallback } from "./auth/AuthCallback";
import { useAuth } from "./auth/authContext";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { draftContext } from "./data/draft";
import { useActiveDraftSession } from "./features/draft/useActiveDraftSession";
import type { InspectorTab } from "./features/draft/IntelligencePanel";

const ChampionDirectory = lazy(() => import("./features/champions/ChampionDirectory"));
const DraftRoom = lazy(() => import("./features/draft/DraftRoom").then((module) => ({ default: module.DraftRoom })));
const MetaDashboard = lazy(() => import("./features/meta/MetaDashboard"));
const AdminWorkspace = lazy(() => import("./features/admin/AdminWorkspace"));
const AgentWorkspace = lazy(() => import("./features/agents/AgentWorkspace"));
const DataExplorer = lazy(() => import("./features/data/DataExplorer"));
const MatchCenter = lazy(() => import("./features/live/MatchCenter"));

export function App() {
  const apiReadiness = useApiReadiness();
  const auth = useAuth();
  const activeDraft = useActiveDraftSession({ organizationId: auth.organizationId, accessToken: auth.accessToken });
  const organizationWorkspace = useOrganizationWorkspace(auth.organizationId, auth.accessToken);
  const [collapsed, setCollapsed] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState("control-front-to-back");
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("intelligence");
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationRevision, setSimulationRevision] = useState(0);
  const simulationTimer = useRef<number | null>(null);

  const runSimulation = () => {
    if (simulationTimer.current !== null) {
      window.clearTimeout(simulationTimer.current);
    }

    setIsSimulating(true);
    simulationTimer.current = window.setTimeout(() => {
      setSimulationRevision((revision) => revision + 1);
      setIsSimulating(false);
      simulationTimer.current = null;
    }, 850);
  };

  const authenticatedContext = {
    organization: organizationWorkspace.data?.context.organization.name ?? "Organization",
    opponent: "No opponent",
    patch: "16.13",
    format: "BO1" as const,
    gameNumber: 1,
    activeSide: "blue" as const,
  };
  const persistedContext = activeDraft.session ? {
    organization: organizationWorkspace.data?.context.organization.name ?? "Organization",
    opponent: activeDraft.session.activeSide === "blue" ? activeDraft.session.redTeam.name : activeDraft.session.blueTeam.name,
    patch: activeDraft.session.patch,
    format: activeDraft.session.seriesFormat,
    gameNumber: activeDraft.session.gameNumber,
    activeSide: activeDraft.session.activeSide,
  } : auth.status === "authenticated" ? authenticatedContext : draftContext;
  const identityLabel = profileLabel(auth.user?.profile);

  if (window.location.pathname === "/auth/callback") return <AuthCallback />;

  return (
    <div className={collapsed ? "app-shell app-shell--collapsed" : "app-shell"}>
      <Sidebar
        collapsed={collapsed}
        organizationName={persistedContext.organization}
        identityName={identityLabel}
        online={auth.status === "authenticated"}
        onToggle={() => setCollapsed((value) => !value)}
      />
      <div className="app-shell__content">
        <TopBar
          context={persistedContext}
          apiReadiness={apiReadiness}
          authStatus={auth.status}
          onSignIn={() => void auth.signIn()}
          onSignOut={() => void auth.signOut()}
        />
        <Routes>
          <Route index element={<Navigate replace to="/draft" />} />
          <Route
            path="/draft"
            element={(
              <Suspense fallback={<RouteLoading />}>
                <DraftRoom
                  selectedPlanId={selectedPlanId}
                  onPlanSelect={setSelectedPlanId}
                  inspectorTab={inspectorTab}
                  onInspectorTabChange={setInspectorTab}
                  isSimulating={isSimulating}
                  simulationRevision={simulationRevision}
                  onRunSimulation={runSimulation}
                  persistedSession={activeDraft.session}
                  sessionState={activeDraft.isLoading ? "loading" : activeDraft.error ? "error" : activeDraft.hasNoSessions ? "empty" : activeDraft.session ? "connected" : "demo"}
                  referenceSession={auth.organizationId && auth.accessToken ? { organizationId: auth.organizationId, accessToken: auth.accessToken } : null}
                  sessions={activeDraft.sessions}
                  series={activeDraft.series}
                  selectedSessionId={activeDraft.selectedId}
                  onSessionSelect={activeDraft.selectSession}
                  onSessionCreate={activeDraft.create}
                  onSeriesCreate={activeDraft.createSeries}
                  onDraftAction={activeDraft.record}
                  onDraftRevert={activeDraft.revert}
                  organizationTeams={organizationWorkspace.data?.teams ?? []}
                  organizationName={organizationWorkspace.data?.context.organization.name ?? "Organization"}
                  onDraftStatusChange={activeDraft.updateStatus}
                />
              </Suspense>
            )}
          />
          <Route
            path="/live"
            element={(
              <Suspense fallback={<RouteLoading />}>
                <MatchCenter
                  organizationId={auth.organizationId}
                  accessToken={auth.accessToken}
                  authStatus={auth.status}
                  onSignIn={() => void auth.signIn()}
                />
              </Suspense>
            )}
          />
          <Route
            path="/champions"
            element={(
              <Suspense fallback={<RouteLoading />}>
                <ChampionDirectory session={null} />
              </Suspense>
            )}
          />
          <Route
            path="/meta"
            element={(
              <Suspense fallback={<RouteLoading />}>
                <MetaDashboard
                  session={auth.organizationId && auth.accessToken ? { organizationId: auth.organizationId, accessToken: auth.accessToken } : null}
                  authStatus={auth.status}
                  onSignIn={() => void auth.signIn()}
                />
              </Suspense>
            )}
          />
          <Route
            path="/admin"
            element={(
              <Suspense fallback={<RouteLoading />}>
                <AdminWorkspace
                  organizationId={auth.organizationId}
                  accessToken={auth.accessToken}
                  authStatus={auth.status}
                  context={organizationWorkspace.data?.context}
                  teams={organizationWorkspace.data?.teams ?? []}
                  onWorkspaceRefresh={() => void organizationWorkspace.mutate()}
                />
              </Suspense>
            )}
          />
          <Route
            path="/data"
            element={(
              <Suspense fallback={<RouteLoading />}>
                <DataExplorer
                  organizationId={auth.organizationId}
                  accessToken={auth.accessToken}
                  authStatus={auth.status}
                  onSignIn={() => void auth.signIn()}
                />
              </Suspense>
            )}
          />
          <Route
            path="/agents"
            element={(
              <Suspense fallback={<RouteLoading />}>
                <AgentWorkspace
                  organizationId={auth.organizationId}
                  accessToken={auth.accessToken}
                  authStatus={auth.status}
                  teams={organizationWorkspace.data?.teams ?? []}
                  sessions={activeDraft.sessions}
                />
              </Suspense>
            )}
          />
          <Route path="*" element={<Navigate replace to="/draft" />} />
        </Routes>
      </div>
    </div>
  );
}

function RouteLoading() {
  return (
    <main className="route-loading" aria-live="polite">
      <LoaderCircle aria-hidden="true" /> Loading workspace
    </main>
  );
}

function profileLabel(profile: Record<string, unknown> | undefined): string {
  for (const value of [profile?.preferred_username, profile?.name, profile?.email]) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "Analyst";
}
