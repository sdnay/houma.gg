import { useEffect, useState } from "react";

import { ArrowRight, Ban, Building2, Clipboard, Database, KeyRound, LockKeyhole, Plus, RefreshCw, RotateCcw, Search, ShieldCheck, Trash2, UserPlus, Users } from "lucide-react";
import useSWR from "swr";

import {
  createAccount, createInvitation, createPlayer, createTeam, listAccountCoverage, listAccounts, listAuditEvents, listInvitations, listMemberships,
  listPlayers, removeMembership, revokeInvitation, updateMembership, type AdminPlayer, type AuditEvent, type MutableRole,
  type AccountCoverage, type OrganizationInvitation, type OrganizationMembership, type PlayerAccount,
} from "../../api/admin";
import type { OrganizationContext, OrganizationTeam } from "../../api/organizations";
import { fetchClubProfile, linkClubProfile, listEsportsTeams, type CatalogRegion, type ClubCatalog, type ClubProfile } from "../../api/club";
import {
  cancelIngestionRequest, createDataSource, createIngestionRequests, listDataSources,
  listIngestionRequests, retryIngestionRequest, updateDataSourceStatus, type DataSource,
  type IngestionRequest,
} from "../../api/dataOperations";
import type { AuthStatus } from "../../auth/authContext";

type Tab = "club" | "teams" | "players" | "accounts" | "data" | "members" | "invitations" | "audit";
const tabs: readonly { id: Tab; label: string }[] = [
  { id: "club", label: "Club" }, { id: "accounts", label: "Known accounts" },
  { id: "teams", label: "Team overrides" }, { id: "players", label: "Player overrides" },
  { id: "data", label: "Data health" }, { id: "members", label: "Staff access" },
  { id: "invitations", label: "Invitations" }, { id: "audit", label: "Audit" },
];
const mutableRoles: readonly MutableRole[] = ["admin", "coach", "analyst", "player", "viewer"];

interface Props {
  readonly organizationId: string | null; readonly accessToken: string | null; readonly authStatus: AuthStatus;
  readonly context: OrganizationContext | undefined; readonly teams: readonly OrganizationTeam[]; readonly onWorkspaceRefresh: () => void;
}

export default function AdminWorkspace(props: Props) {
  const [tab, setTab] = useState<Tab>("club");
  const [message, setMessage] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const session = props.organizationId && props.accessToken ? { organizationId: props.organizationId, accessToken: props.accessToken } : null;
  const role = props.context?.membership.role;
  const canManageRoster = role === "owner" || role === "admin" || role === "coach";
  const canManageAccounts = role === "owner" || role === "admin";
  const canManageMembers = role === "owner" || role === "admin";
  const canReadData = canManageMembers || role === "coach" || role === "analyst";
  const canRequestData = canReadData;
  const canManageData = canManageMembers;
  const players = useSWR(session ? ["admin-players", session.organizationId] : null, () => listPlayers(session!), { revalidateOnFocus: false });
  const club = useSWR(session ? ["club-profile", session.organizationId] : null, () => fetchClubProfile(session!), { revalidateOnFocus: false });
  const memberships = useSWR(session && canManageMembers ? ["admin-memberships", session.organizationId] : null, () => listMemberships(session!), { revalidateOnFocus: false });
  const invitations = useSWR(session && canManageMembers ? ["admin-invitations", session.organizationId] : null, () => listInvitations(session!), { revalidateOnFocus: false });
  const audit = useSWR(session && canManageMembers ? ["admin-audit", session.organizationId] : null, () => listAuditEvents(session!), { revalidateOnFocus: false });
  const dataSources = useSWR(session && canReadData ? ["admin-data-sources", session.organizationId] : null, () => listDataSources(session!), { revalidateOnFocus: false });
  const ingestionRequests = useSWR(session && canReadData ? ["admin-ingestion-requests", session.organizationId] : null, () => listIngestionRequests(session!), { revalidateOnFocus: false });
  const accountCoverage = useSWR(session ? ["admin-account-coverage", session.organizationId] : null, () => listAccountCoverage(session!), { revalidateOnFocus: false });
  const [selectedPlayerId, setSelectedPlayerId] = useState("");
  const coveredPlayerIds = new Set(accountCoverage.data?.players.map((player) => player.playerId) ?? []);
  const effectivePlayerId = selectedPlayerId && (coveredPlayerIds.size === 0 || coveredPlayerIds.has(selectedPlayerId))
    ? selectedPlayerId
    : accountCoverage.data?.players[0]?.playerId ?? players.data?.items[0]?.id ?? "";
  const accounts = useSWR(session && effectivePlayerId ? ["admin-accounts", session.organizationId, effectivePlayerId] : null, () => listAccounts(session!, effectivePlayerId), { revalidateOnFocus: false });

  const refresh = async () => {
    props.onWorkspaceRefresh();
    await Promise.all([club.mutate(), players.mutate(), memberships.mutate(), invitations.mutate(), audit.mutate(), accounts.mutate(), accountCoverage.mutate(), dataSources.mutate(), ingestionRequests.mutate()]);
  };
  const run = async (operation: () => Promise<unknown>, success: string) => {
    setMessage(null);
    try { await operation(); setMessage(success); await refresh(); } catch (cause) { setMessage(cause instanceof Error ? cause.message : "Operation failed"); }
  };

  if (!session) return <IdentityGate status={props.authStatus} />;
  return (
    <main className="admin-page">
      <header className="admin-page__header">
        <div><h1>Organization administration</h1><p>{props.context?.organization.name ?? "Loading organization"} / {role ?? "verifying permissions"}</p></div>
        <button className="admin-icon-button" type="button" title="Refresh administration data" onClick={() => void refresh()}><RefreshCw aria-hidden="true" /></button>
      </header>
      <nav className="admin-tabs" aria-label="Administration sections">
        {tabs.map((item) => <button key={item.id} type="button" aria-pressed={tab === item.id} className={tab === item.id ? "admin-tabs__item admin-tabs__item--active" : "admin-tabs__item"} onClick={() => setTab(item.id)}>{item.label}</button>)}
      </nav>
      {message ? <div className="admin-notice" role="status">{message}</div> : null}
      {secret ? <SecretNotice secret={secret} onClose={() => setSecret(null)} /> : null}
      <section className="admin-page__content">
        {tab === "club" ? <ClubView profile={club.data} loading={club.isLoading} canManage={canManageRoster} session={session} onLinked={async () => { await refresh(); setMessage("Club profile linked and roster projected"); }} /> : null}
        {tab === "teams" ? <TeamsView teams={props.teams} canManage={canManageRoster} onCreate={(input) => run(() => createTeam(session, input), "Team created")} /> : null}
        {tab === "players" ? <PlayersView players={players.data?.items ?? []} teams={props.teams} canManage={canManageRoster} onCreate={(input) => run(() => createPlayer(session, input), "Player created")} /> : null}
        {tab === "accounts" ? <AccountsView players={players.data?.items ?? []} coverage={accountCoverage.data} selectedId={effectivePlayerId} onSelect={setSelectedPlayerId} accounts={accounts.data?.items ?? []} canManage={canManageAccounts} onCreate={(input) => run(() => createAccount(session, effectivePlayerId, input), "Account attached")} /> : null}
        {tab === "data" ? canReadData ? <DataOperationsView sources={dataSources.data?.items ?? []} requests={ingestionRequests.data?.items ?? []} canManage={canManageData} canRequest={canRequestData} onCreateSource={(input) => run(() => createDataSource(session, input), "Data source registered for review")} onSourceStatus={(id, status, reason) => run(() => updateDataSourceStatus(session, id, status, reason), `Data source ${status.replace("_", " ")}`)} onCreateRequests={(input) => run(async () => { const result = await createIngestionRequests(session, input); setMessage(`${result.createdCount} ingestion request${result.createdCount === 1 ? "" : "s"} queued`); }, "Ingestion requests queued")} onRetry={(id) => run(() => retryIngestionRequest(session, id), "Ingestion request queued again")} onCancel={(id) => run(() => cancelIngestionRequest(session, id), "Ingestion request cancelled")} /> : <PermissionState /> : null}
        {tab === "members" ? canManageMembers ? <MembersView items={memberships.data?.items ?? []} onRole={(id, value) => run(() => updateMembership(session, id, value), "Member role updated")} onRemove={(id) => run(() => removeMembership(session, id), "Member removed")} /> : <PermissionState /> : null}
        {tab === "invitations" ? canManageMembers ? <InvitationsView items={invitations.data?.items ?? []} onCreate={async (input) => { try { const result = await createInvitation(session, input); setSecret(result.token); setMessage("Invitation created"); await invitations.mutate(); } catch (cause) { setMessage(cause instanceof Error ? cause.message : "Invitation failed"); } }} onRevoke={(id) => run(() => revokeInvitation(session, id), "Invitation revoked")} /> : <PermissionState /> : null}
        {tab === "audit" ? canManageMembers ? <AuditView items={audit.data?.items ?? []} /> : <PermissionState /> : null}
      </section>
    </main>
  );
}

function IdentityGate({ status }: { readonly status: AuthStatus }) { return <main className="admin-page"><div className="admin-state"><LockKeyhole aria-hidden="true" /><strong>{status === "unconfigured" ? "Identity provider required" : "Sign in to administer this organization"}</strong><p>Administrative data is private and organization-scoped.</p></div></main>; }
function PermissionState() { return <div className="admin-state"><ShieldCheck aria-hidden="true" /><strong>Restricted to organization administrators</strong><p>Your role can view roster data but cannot manage access or audit events.</p></div>; }

function ClubView({ profile, loading, canManage, session, onLinked }: { readonly profile: ClubProfile | undefined; readonly loading: boolean; readonly canManage: boolean; readonly session: { readonly organizationId: string; readonly accessToken: string }; readonly onLinked: () => Promise<void> }) {
  const [query, setQuery] = useState("");
  const [region, setRegion] = useState<"ALL" | CatalogRegion>("ALL");
  const [selectingClub, setSelectingClub] = useState(false);
  const [catalog, setCatalog] = useState<ClubCatalog | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sessionOrganizationId = session.organizationId;
  const sessionAccessToken = session.accessToken;

  useEffect(() => {
    if ((profile?.status === "linked" && !selectingClub) || query.trim().length === 1) return;
    const timer = window.setTimeout(() => {
      setLoadingCatalog(true);
      setError(null);
      void listEsportsTeams(
        { organizationId: sessionOrganizationId, accessToken: sessionAccessToken },
        {
          ...(query.trim() ? { query: query.trim() } : {}),
          ...(region === "ALL" ? {} : { region }),
        },
      )
        .then((response) => {
          setCatalog(response);
        })
        .catch((cause) => setError(cause instanceof Error ? cause.message : "Club catalog failed"))
        .finally(() => setLoadingCatalog(false));
    }, query.trim() ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [profile?.status, query, region, reloadVersion, selectingClub, sessionAccessToken, sessionOrganizationId]);

  useEffect(() => {
    if (catalog?.discoveryStatus !== "queued" && catalog?.discoveryStatus !== "processing") return;
    const timer = window.setTimeout(() => setReloadVersion((value) => value + 1), 2_000);
    return () => window.clearTimeout(timer);
  }, [catalog?.discoveryStatus]);

  if (loading) return <div className="admin-state"><RefreshCw className="spin" aria-hidden="true" /><strong>Loading club profile</strong></div>;
  if (profile?.status === "linked" && profile.team && !selectingClub) {
    return <div className="club-profile">
      <header className="club-profile__identity">
        <span className="club-profile__logo">{profile.team.acronym ?? profile.team.name.slice(0, 2)}{profile.team.imageUrl ? <img alt="" src={profile.team.imageUrl} /> : null}</span>
        <div><small>{regionLabel(profile.team.catalogRegion)}</small><h2>{profile.team.name}</h2><p>{profile.team.region ?? "International"} / {profile.team.provider === "grid" ? "Official GRID data" : "PandaScore catalog"}</p></div>
        <span className="club-profile__sync"><ShieldCheck aria-hidden="true" /><strong>Automatic sync</strong><small>{profile.lastProjectedAt ? `Updated ${formatDate(profile.lastProjectedAt)}` : "Projection queued"}</small></span>
        {canManage ? <button className="secondary-button club-profile__change" type="button" onClick={() => { setQuery(""); setRegion(profile.team!.catalogRegion); setSelectingClub(true); }}><RotateCcw aria-hidden="true" />Change club</button> : null}
      </header>
      <div className="club-coverage" aria-label="Club data coverage">
        <CoverageMetric value={String(profile.coverage.rosterPlayers)} label="Roster players" />
        <CoverageMetric value={`${profile.coverage.playersWithAccounts}/${profile.coverage.rosterPlayers}`} label="Account coverage" />
        <CoverageMetric value={String(profile.coverage.riotReadyAccounts)} label="Riot-ready IDs" />
        <CoverageMetric value={String(profile.coverage.upcomingFixtures)} label="30-day fixtures" />
        <CoverageMetric value={String(profile.coverage.accessibleMatches)} label="Riot game records" />
      </div>
      <SectionTitle icon={Users} title="Current roster" count={profile.roster.length} />
      <DataTable headers={["Player", "Role", "Country", "Accounts"]}>{profile.roster.map((player) => <div className="admin-table__row club-roster-row" role="row" key={player.id}><span className="club-roster-row__player"><i>{player.handle.slice(0, 2).toUpperCase()}{player.imageUrl ? <img alt="" src={player.imageUrl} /> : null}</i><strong>{player.handle}</strong></span><span>{player.role ?? "Unassigned"}</span><span>{player.nationality ?? "-"}</span><span className={player.riotReadyAccountCount > 0 ? "club-account-state club-account-state--ready" : "club-account-state"}>{player.riotReadyAccountCount > 0 ? `${player.riotReadyAccountCount} Riot-ready` : player.accountCount > 0 ? `${player.accountCount} known` : "Not linked"}</span></div>)}</DataTable>
    </div>;
  }

  return <div className="club-onboarding">
    <header className="club-onboarding__header"><Building2 aria-hidden="true" /><div><small>{profile?.status === "linked" ? "Organization club" : "Organization setup"}</small><h2>{profile?.status === "linked" ? "Choose another professional club" : "Select your professional club"}</h2><p>{profile?.status === "linked" && profile.team ? `Current club: ${profile.team.name}. The roster and match views will update automatically.` : "Global team catalog and current roster."}</p></div>{profile?.status === "linked" ? <button className="secondary-button club-onboarding__cancel" type="button" onClick={() => setSelectingClub(false)}>Cancel</button> : null}</header>
    {canManage ? <div className="club-catalog-toolbar"><label><Search aria-hidden="true" /><input value={query} maxLength={120} placeholder="Search teams" aria-label="Search teams" onChange={(event) => setQuery(event.target.value)} /></label><span className={`club-catalog-status club-catalog-status--${catalog?.catalogStatus ?? "syncing"}`}><i />{catalogStatusLabel(catalog?.catalogStatus)}</span></div> : <PermissionState />}
    <div className="club-region-tabs" role="tablist" aria-label="Competitive region">
      {(["ALL", "EMEA", "KOREA", "CHINA", "AMERICAS", "PACIFIC", "INTERNATIONAL"] as const).map((item) => <button key={item} type="button" role="tab" aria-selected={region === item} onClick={() => setRegion(item)}><span>{item === "ALL" ? "All" : regionLabel(item)}</span><small>{catalogRegionCount(catalog, item)}</small></button>)}
    </div>
    {error ? <p className="form-error" role="alert">{error}</p> : null}
    {catalog?.discoveryStatus === "queued" || catalog?.discoveryStatus === "processing" ? <p className="club-discovery-state" role="status"><RefreshCw className="spin" aria-hidden="true" />Refreshing the provider catalog...</p> : null}
    {catalog?.discoveryStatus === "failed" || catalog?.catalogStatus === "degraded" ? <p className="form-error" role="alert">The club data provider is temporarily delayed. Existing catalog data remains available.</p> : null}
    <div className="club-catalog-heading"><strong>{loadingCatalog ? "Loading teams" : `${catalog?.total ?? 0} teams`}</strong>{catalog && catalog.total > catalog.items.length ? <small>First {catalog.items.length} results</small> : null}</div>
    {loadingCatalog && !catalog ? <div className="club-catalog-loading" aria-label="Loading club catalog">{Array.from({ length: 8 }, (_, index) => <i key={index} />)}</div> : null}
    {!loadingCatalog && catalog?.items.length === 0 ? <div className="club-catalog-empty"><Building2 aria-hidden="true" /><strong>{catalog.catalogStatus === "awaiting_provider" ? "Club catalog awaiting provider sync" : "No teams found"}</strong><small>{query.trim() ? "The current filters have no result." : "Platform synchronization is pending."}</small></div> : null}
    {catalog && catalog.items.length > 0 ? <div className="club-catalog-grid">{catalog.items.map((team) => <button className="club-catalog-card" type="button" key={team.id} disabled={!canManage || linkingId !== null} onClick={() => { setLinkingId(team.id); setError(null); void linkClubProfile(session, team.id).then(async () => { await onLinked(); setSelectingClub(false); }).catch((cause) => setError(cause instanceof Error ? cause.message : "Club link failed")).finally(() => setLinkingId(null)); }}><span className="club-catalog-card__logo">{team.acronym ?? team.name.slice(0, 2)}{team.imageUrl ? <img alt="" src={team.imageUrl} /> : null}</span><span className="club-catalog-card__name"><strong>{team.name}</strong><small>{team.region ?? regionLabel(team.catalogRegion)}</small></span>{linkingId === team.id ? <RefreshCw className="spin" aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}</button>)}</div> : null}
  </div>;
}

function CoverageMetric({ value, label }: { readonly value: string; readonly label: string }) { return <div><strong>{value}</strong><span>{label}</span></div>; }
function catalogRegionCount(catalog: ClubCatalog | null, region: "ALL" | CatalogRegion) { return region === "ALL" ? catalog?.regions.reduce((sum, item) => sum + item.count, 0) ?? 0 : catalog?.regions.find((item) => item.id === region)?.count ?? 0; }
function regionLabel(region: CatalogRegion) { return ({ EMEA: "EMEA", KOREA: "Korea", CHINA: "China", AMERICAS: "Americas", PACIFIC: "Pacific", INTERNATIONAL: "International" } as const)[region]; }
function catalogStatusLabel(status: ClubCatalog["catalogStatus"] | undefined) { return ({ ready: "Catalog live", syncing: "Syncing", awaiting_provider: "Provider pending", degraded: "Delayed" } as const)[status ?? "syncing"]; }

function TeamsView({ teams, canManage, onCreate }: { readonly teams: readonly OrganizationTeam[]; readonly canManage: boolean; readonly onCreate: (input: { name: string; slug: string; region: string | null }) => Promise<void> }) {
  return <><SectionTitle icon={Users} title="Teams" count={teams.length} />{canManage ? <InlineForm labels={["Name", "Slug", "Region"]} names={["name", "slug", "region"]} onSubmit={(data) => onCreate({ name: data["name"] ?? "", slug: data["slug"] ?? "", region: data["region"] || null })} /> : null}<DataTable headers={["Name", "Slug", "Region", "Created"]}>{teams.map((team) => <div className="admin-table__row" role="row" key={team.id}><strong>{team.name}</strong><code>{team.slug}</code><span>{team.region ?? "-"}</span><span>{formatDate(team.createdAt)}</span></div>)}</DataTable></>;
}
function PlayersView({ players, teams, canManage, onCreate }: { readonly players: readonly AdminPlayer[]; readonly teams: readonly OrganizationTeam[]; readonly canManage: boolean; readonly onCreate: (input: { handle: string; teamId: string | null; primaryRole: string | null; countryCode: string | null }) => Promise<void> }) {
  return <><SectionTitle icon={Users} title="Players" count={players.length} />{canManage ? <form className="admin-form" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); void onCreate({ handle: String(form.get("handle")), teamId: String(form.get("teamId")) || null, primaryRole: String(form.get("primaryRole")) || null, countryCode: String(form.get("countryCode")).toUpperCase() || null }).then(() => event.currentTarget.reset()); }}><Field name="handle" label="Handle" required /><SelectField name="teamId" label="Team" options={teams.map((team) => [team.id, team.name])} /><SelectField name="primaryRole" label="Role" options={["TOP", "JGL", "MID", "BOT", "SUP"].map((value) => [value, value])} /><Field name="countryCode" label="Country" maxLength={2} /><SubmitButton /></form> : null}<DataTable headers={["Handle", "Team", "Role", "Country"]}>{players.map((player) => <div className="admin-table__row" role="row" key={player.id}><strong>{player.handle}</strong><span>{player.team?.name ?? "Unassigned"}</span><span>{player.primaryRole ?? "-"}</span><span>{player.countryCode ?? "-"}</span></div>)}</DataTable></>;
}

function accountSyncLabel(account: PlayerAccount) {
  if (account.resolutionStatus !== "completed") {
    return account.resolutionStatus ? `Identity ${account.resolutionStatus}` : (account.status === "verified" ? "Unsupported region" : "Awaiting verification");
  }
  if (account.discoveryStatus === "processing") return "History scanning";
  if (account.discoveryStatus === "failed") return "History failed";
  if (account.discoveryStatus === "queued" && account.discoveryLastScannedAt === null) return "History queued";
  if (account.discoveryLastScannedAt !== null) return `${account.discoveryLastQueuedCount ?? 0} new / ${account.discoveryLastDiscoveredCount ?? 0} found`;
  return "Identity resolved";
}

function AccountsView({ players, coverage, selectedId, onSelect, accounts, canManage, onCreate }: { readonly players: readonly AdminPlayer[]; readonly coverage: AccountCoverage | undefined; readonly selectedId: string; readonly onSelect: (id: string) => void; readonly accounts: readonly PlayerAccount[]; readonly canManage: boolean; readonly onCreate: (input: { platformRegion: string; gameName: string; tagLine: string; accountType: string; status: string; confidence: number; sourceType: string; evidenceNote?: string | null }) => Promise<void> }) {
  const playerOptions = players.map((player) => [
    player.id,
    `${player.handle}${player.team?.name ? ` · ${player.team.name}` : ""}`,
  ] as const);
  return <>
    <SectionTitle icon={KeyRound} title="Solo queue coverage" count={coverage?.summary.rosterPlayers ?? players.length} />
    {coverage ? <>
      <div className="club-coverage club-coverage--accounts" aria-label="Solo queue data coverage">
        <CoverageMetric value={`${coverage.summary.playersWithAccounts}/${coverage.summary.rosterPlayers}`} label="Players linked" />
        <CoverageMetric value={`${coverage.summary.riotReadyPlayers}/${coverage.summary.rosterPlayers}`} label="Riot-ready" />
        <CoverageMetric value={`${coverage.summary.scannedPlayers}/${coverage.summary.rosterPlayers}`} label="History scanned" />
        <CoverageMetric value={String(coverage.summary.discoveredMatches)} label="Games discovered" />
        <CoverageMetric value={String(coverage.summary.ingestedMatches)} label="Games available" />
        <CoverageMetric value={registryStatusLabel(coverage.publicRegistry.state)} label="Public registry" />
      </div>
      <p className="admin-registry-attribution">Account evidence: <a href="https://lol.fandom.com/wiki/League_of_Legends_Esports_Wiki" target="_blank" rel="noreferrer">Leaguepedia</a> · CC BY-SA 3.0 · Riot Account-V1 verified</p>
      <DataTable headers={["Player", "Accounts", "Riot-ready", "SoloQ games", "Last sync"]} columns={5}>
        {coverage.players.map((player) => <div className="admin-table__row admin-table__row--accounts" role="row" key={player.playerId}>
          <strong>{player.handle}<small>{player.primaryRole ? ` · ${player.primaryRole}` : ""}</small></strong>
          <span>{player.accountCount}</span>
          <span className={player.riotReadyAccountCount > 0 ? "admin-status admin-status--completed" : "admin-status admin-status--inactive"}>{player.riotReadyAccountCount > 0 ? `${player.riotReadyAccountCount} ready` : "Missing"}</span>
          <span>{player.ingestedMatchCount} / {player.discoveredMatchCount}</span>
          <span>{player.lastScannedAt ? formatDate(player.lastScannedAt) : "Pending"}</span>
        </div>)}
      </DataTable>
    </> : null}
    <SectionTitle icon={KeyRound} title="Account registry" count={accounts.length} />
    <label className="admin-player-picker"><span>Player</span><select value={selectedId} onChange={(event) => onSelect(event.target.value)}>{playerOptions.map(([id, label]) => <option value={id} key={id}>{label}</option>)}</select></label>
    {canManage && selectedId ? <form className="admin-form" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); void onCreate({ platformRegion: String(form.get("platformRegion")).toUpperCase(), gameName: String(form.get("gameName")), tagLine: String(form.get("tagLine")), accountType: String(form.get("accountType")), status: String(form.get("status")), confidence: Number(form.get("confidence")), sourceType: "organization", evidenceNote: String(form.get("evidenceNote")) || null }).then(() => event.currentTarget.reset()); }}>
      <Field name="gameName" label="Game name" required />
      <Field name="tagLine" label="Tag" required />
      <Field name="platformRegion" label="Region" required defaultValue="EUW1" />
      <SelectField name="accountType" label="Type" defaultValue="official" options={[["official", "Official"], ["soloq", "Solo queue"], ["bootcamp", "Bootcamp"], ["secondary", "Secondary"]]} />
      <SelectField name="status" label="Evidence" defaultValue="verified" options={[["verified", "Verified"], ["likely", "Likely"], ["possible", "Possible"], ["rejected", "Rejected"]]} />
      <Field name="confidence" label="Confidence" type="number" min="0" max="1" step="0.01" defaultValue="1" />
      <Field name="evidenceNote" label="Evidence note" />
      <SubmitButton />
    </form> : null}
    <DataTable headers={["Riot ID", "Region", "Type", "Evidence", "History sync"]} columns={5}>{accounts.map((account) => <div className="admin-table__row admin-table__row--accounts" role="row" key={account.id}><strong>{account.gameName}#{account.tagLine}</strong><span>{account.platformRegion}</span><span>{account.accountType}</span><span title={account.evidenceNote ?? account.sourceReference ?? undefined}>{account.status} / {Math.round(account.confidence * 100)}%</span><span className={`admin-status admin-status--${account.discoveryStatus ?? account.resolutionStatus ?? "inactive"}`} title={account.discoveryErrorCode ?? account.resolutionErrorCode ?? undefined}>{accountSyncLabel(account)}</span></div>)}</DataTable>
  </>;
}

function registryStatusLabel(state: AccountCoverage["publicRegistry"]["state"]) {
  return ({ awaiting_source: "Awaiting feed", syncing: "Syncing", ready: "Active", degraded: "Delayed" } as const)[state];
}

interface DataOperationsViewProps {
  readonly sources: readonly DataSource[];
  readonly requests: readonly IngestionRequest[];
  readonly canManage: boolean;
  readonly canRequest: boolean;
  readonly onCreateSource: (input: {
    name: string;
    authorizationBasis: DataSource["authorizationBasis"];
    authorizationReference: string;
    purpose: string;
    retentionDays: number;
  }) => Promise<void>;
  readonly onSourceStatus: (
    id: string,
    status: "active" | "suspended" | "revoked",
    reason?: string,
  ) => Promise<void>;
  readonly onCreateRequests: (input: {
    dataSourceId: string;
    regionalRoute: IngestionRequest["regionalRoute"];
    matchIds: readonly string[];
    priority: number;
  }) => Promise<void>;
  readonly onRetry: (id: string) => Promise<void>;
  readonly onCancel: (id: string) => Promise<void>;
}

function DataOperationsView(props: DataOperationsViewProps) {
  const activeSources = props.sources.filter((source) => source.status === "active");
  return <div className="data-operations">
    <section>
      <SectionTitle icon={Database} title="Authorized sources" count={props.sources.length} />
      {props.canManage ? <form className="admin-form admin-form--data-source" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void props.onCreateSource({
          name: String(form.get("name")),
          authorizationBasis: String(form.get("authorizationBasis")) as DataSource["authorizationBasis"],
          authorizationReference: String(form.get("authorizationReference")),
          purpose: String(form.get("purpose")),
          retentionDays: Number(form.get("retentionDays")),
        }).then(() => event.currentTarget.reset());
      }}>
        <Field name="name" label="Source name" required />
        <SelectField name="authorizationBasis" label="Authorization" options={[["organization_owned", "Organization owned"], ["public_documented", "Public documented"], ["contractual_permission", "Contractual permission"]]} required />
        <Field name="authorizationReference" label="Evidence reference" required />
        <Field name="purpose" label="Purpose" required />
        <Field name="retentionDays" label="Retention days" type="number" min="30" max="3650" defaultValue="365" required />
        <SubmitButton label="Register" />
      </form> : null}
      <DataTable headers={["Source", "Authorization", "Status", "Controls"]}>
        {props.sources.map((source) => <div className="admin-table__row" role="row" key={source.id}>
          <span className="admin-primary-cell"><strong>{source.name}</strong><small title={source.authorizationReference}>{source.authorizationReference}</small></span>
          <span>{formatAuthorizationBasis(source.authorizationBasis)} / {source.retentionDays}d</span>
          <span className={`admin-status admin-status--${source.status}`}>{source.status.replace("_", " ")}</span>
          {props.canManage ? <DataSourceControls source={source} onStatus={props.onSourceStatus} /> : <span>{source.reviewedAt ? formatDate(source.reviewedAt) : "Awaiting review"}</span>}
        </div>)}
      </DataTable>
    </section>
    <section>
      <SectionTitle icon={Database} title="Match ingestion queue" count={props.requests.length} />
      {props.canRequest && activeSources.length > 0 ? <form className="admin-form admin-form--ingestion" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const matchIds = [...new Set(String(form.get("matchIds")).toUpperCase().split(/[\s,]+/).filter(Boolean))].slice(0, 25);
        void props.onCreateRequests({
          dataSourceId: String(form.get("dataSourceId")),
          regionalRoute: String(form.get("regionalRoute")) as IngestionRequest["regionalRoute"],
          matchIds,
          priority: Number(form.get("priority")),
        }).then(() => event.currentTarget.reset());
      }}>
        <SelectField name="dataSourceId" label="Active source" options={activeSources.map((source) => [source.id, source.name])} required />
        <SelectField name="regionalRoute" label="Regional route" options={[["europe", "Europe"], ["americas", "Americas"], ["asia", "Asia"], ["sea", "SEA"]]} required />
        <label className="admin-field admin-field--matches"><span>Match IDs, max 25</span><textarea name="matchIds" rows={2} placeholder="EUW1_..." required /></label>
        <Field name="priority" label="Priority" type="number" min="0" max="100" defaultValue="50" required />
        <SubmitButton label="Queue" />
      </form> : null}
      {props.canRequest && activeSources.length === 0 ? <div className="admin-inline-state"><ShieldCheck aria-hidden="true" /><span>Approve a source before queueing Match-V5 data.</span></div> : null}
      <DataTable headers={["Match", "Source", "Status", "Controls"]}>
        {props.requests.map((request) => <div className="admin-table__row" role="row" key={request.id}>
          <span className="admin-primary-cell"><strong>{request.matchId}</strong><small>{request.regionalRoute} / priority {request.priority}</small></span>
          <span>{request.sourceName}</span>
          <span className={`admin-status admin-status--${request.status}`} title={request.lastErrorCode ?? undefined}>{request.status}</span>
          <span className="admin-row-controls">
            {(request.status === "failed" || request.status === "cancelled") ? <button className="admin-row-action" type="button" title="Retry ingestion" onClick={() => void props.onRetry(request.id)}><RotateCcw aria-hidden="true" /></button> : null}
            {request.status === "queued" ? <button className="admin-row-action" type="button" title="Cancel queued ingestion" onClick={() => void props.onCancel(request.id)}><Ban aria-hidden="true" /></button> : null}
            <small>{request.attemptCount} attempt{request.attemptCount === 1 ? "" : "s"}</small>
          </span>
        </div>)}
      </DataTable>
    </section>
  </div>;
}

function DataSourceControls({ source, onStatus }: { readonly source: DataSource; readonly onStatus: DataOperationsViewProps["onSourceStatus"] }) {
  const [reason, setReason] = useState("");
  if (source.status === "revoked") return <span className="admin-row-controls"><small>Access revoked</small></span>;
  if (source.status === "pending_review") return <span className="admin-row-controls"><button className="admin-row-action" type="button" title="Approve source authorization" onClick={() => void onStatus(source.id, "active")}><ShieldCheck aria-hidden="true" /></button><small>Review evidence</small></span>;
  if (source.status === "suspended") return <span className="admin-row-controls"><button className="admin-row-action" type="button" title="Reactivate reviewed source" onClick={() => void onStatus(source.id, "active")}><ShieldCheck aria-hidden="true" /></button><input aria-label={`Revocation reason for ${source.name}`} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Revocation reason" /><button className="admin-row-action" type="button" title="Revoke source permanently" disabled={reason.trim().length < 3} onClick={() => void onStatus(source.id, "revoked", reason.trim())}><Trash2 aria-hidden="true" /></button></span>;
  return <span className="admin-row-controls"><input aria-label={`Suspension reason for ${source.name}`} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Suspension reason" /><button className="admin-row-action" type="button" title="Suspend source access" disabled={reason.trim().length < 3} onClick={() => void onStatus(source.id, "suspended", reason.trim())}><Ban aria-hidden="true" /></button></span>;
}
function MembersView({ items, onRole, onRemove }: { readonly items: readonly OrganizationMembership[]; readonly onRole: (id: string, role: MutableRole) => Promise<void>; readonly onRemove: (id: string) => Promise<void> }) { return <><SectionTitle icon={Users} title="Members" count={items.length} /><DataTable headers={["Identity subject", "Role", "Updated", "Actions"]}>{items.map((item) => <div className="admin-table__row" role="row" key={item.id}><code title={item.userSubject}>{item.userSubject}</code>{item.role === "owner" ? <strong>owner</strong> : <select aria-label={`Role for ${item.userSubject}`} value={item.role} onChange={(event) => void onRole(item.id, event.target.value as MutableRole)}>{mutableRoles.map((role) => <option key={role}>{role}</option>)}</select>}<span>{formatDate(item.updatedAt)}</span><button className="admin-row-action" type="button" title="Remove member" disabled={item.role === "owner"} onClick={() => void onRemove(item.id)}><Trash2 aria-hidden="true" /></button></div>)}</DataTable></>; }
function InvitationsView({ items, onCreate, onRevoke }: { readonly items: readonly OrganizationInvitation[]; readonly onCreate: (input: { email: string; role: MutableRole; expiresInHours: number }) => Promise<void>; readonly onRevoke: (id: string) => Promise<void> }) { return <><SectionTitle icon={UserPlus} title="Invitations" count={items.length} /><form className="admin-form" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); void onCreate({ email: String(form.get("email")), role: String(form.get("role")) as MutableRole, expiresInHours: Number(form.get("expiresInHours")) }).then(() => event.currentTarget.reset()); }}><Field name="email" label="Email" type="email" required /><SelectField name="role" label="Role" options={mutableRoles.map((role) => [role, role])} /><Field name="expiresInHours" label="Hours" type="number" min="1" max="168" defaultValue="72" /><SubmitButton /></form><DataTable headers={["Email", "Role", "Status", "Expires"]}>{items.map((item) => <div className="admin-table__row" role="row" key={item.id}><strong>{item.email}</strong><span>{item.role}</span><span className={`admin-status admin-status--${item.status}`}>{item.status}</span><span>{formatDate(item.expiresAt)} {item.status === "pending" ? <button className="admin-row-action" type="button" title="Revoke invitation" onClick={() => void onRevoke(item.id)}><Trash2 aria-hidden="true" /></button> : null}</span></div>)}</DataTable></>; }
function AuditView({ items }: { readonly items: readonly AuditEvent[] }) { return <><SectionTitle icon={Database} title="Audit events" count={items.length} /><DataTable headers={["Action", "Entity", "Actor", "Time"]}>{items.map((item) => <div className="admin-table__row" role="row" key={item.id}><strong>{item.action}</strong><span>{item.entityType}{item.entityId ? ` #${item.entityId}` : ""}</span><code title={item.actorSubject ?? "System"}>{item.actorSubject ?? "System"}</code><span>{formatDate(item.occurredAt)}</span></div>)}</DataTable></>; }

function SectionTitle({ icon: Icon, title, count }: { readonly icon: typeof Users; readonly title: string; readonly count: number }) { return <header className="admin-section-title"><Icon aria-hidden="true" /><h2>{title}</h2><span>{count}</span></header>; }
function DataTable({ headers, children, columns = 4 }: { readonly headers: readonly string[]; readonly children: React.ReactNode; readonly columns?: 4 | 5 }) { return <div className={columns === 5 ? "admin-table admin-table--five" : "admin-table"} role="table"><div className="admin-table__header" role="row">{headers.map((header) => <span role="columnheader" key={header}>{header}</span>)}</div>{children}</div>; }
function InlineForm({ labels, names, onSubmit }: { readonly labels: readonly string[]; readonly names: readonly string[]; readonly onSubmit: (values: Record<string, string>) => Promise<void> }) { return <form className="admin-form" onSubmit={(event) => { event.preventDefault(); const values = Object.fromEntries(new FormData(event.currentTarget).entries()) as Record<string, string>; void onSubmit(values).then(() => event.currentTarget.reset()); }}>{names.map((name, index) => <Field key={name} name={name} label={labels[index]!} required={index < 2} />)}<SubmitButton /></form>; }
function Field(props: React.InputHTMLAttributes<HTMLInputElement> & { readonly label: string; readonly name: string }) { const { label, ...input } = props; return <label className="admin-field"><span>{label}</span><input {...input} /></label>; }
function SelectField({ name, label, options, required = false, defaultValue = "" }: { readonly name: string; readonly label: string; readonly options: readonly (readonly string[])[]; readonly required?: boolean; readonly defaultValue?: string }) { return <label className="admin-field"><span>{label}</span><select name={name} required={required} defaultValue={defaultValue}><option value="">{required ? "Select" : "None"}</option>{options.map(([value, text]) => <option value={value} key={value}>{text}</option>)}</select></label>; }
function SubmitButton({ label = "Add" }: { readonly label?: string }) { return <button className="admin-submit" type="submit"><Plus aria-hidden="true" /> {label}</button>; }
function SecretNotice({ secret, onClose }: { readonly secret: string; readonly onClose: () => void }) { return <div className="admin-secret" role="alert"><KeyRound aria-hidden="true" /><div><strong>Invitation token, shown once</strong><code>{secret}</code></div><button type="button" title="Copy invitation token" onClick={() => void navigator.clipboard.writeText(secret)}><Clipboard aria-hidden="true" /></button><button type="button" onClick={onClose}>Done</button></div>; }
const dateFormatter = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
function formatDate(value: string) { return dateFormatter.format(new Date(value)); }
function formatAuthorizationBasis(value: DataSource["authorizationBasis"]) { return value.split("_").map((part) => part[0]?.toUpperCase() + part.slice(1)).join(" "); }
