import { useMemo, useState } from "react";

import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Database,
  Filter,
  LockKeyhole,
  RefreshCw,
  SearchX,
  ShieldCheck,
  ShoppingBag,
  Swords,
  XCircle,
} from "lucide-react";
import { Link, useSearchParams } from "react-router";
import useSWR from "swr";
import useSWRInfinite from "swr/infinite";

import {
  getMatch,
  listMatches,
  listTimelineEvents,
  type MatchDetail,
  type MatchFilters,
  type MatchSession,
  type MatchSummary,
  type TimelineEvent,
} from "../../api/matches";
import { listPlayers, type AdminPlayer } from "../../api/admin";
import type { ChampionReference } from "../../api/reference";
import type { AuthStatus } from "../../auth/authContext";
import { championPortraitAssetPath, itemPortraitAssetPath } from "../../config/dataDragon";
import { useChampionCatalog } from "../champions/useChampionCatalog";

type InspectorTab = "summary" | "timeline" | "quality";

interface Props {
  readonly organizationId: string | null;
  readonly accessToken: string | null;
  readonly authStatus: AuthStatus;
  readonly onSignIn: () => void;
}

export default function DataExplorer(props: Props) {
  const session = props.organizationId && props.accessToken
    ? { organizationId: props.organizationId, accessToken: props.accessToken }
    : null;
  if (!session) return <IdentityGate status={props.authStatus} onSignIn={props.onSignIn} />;
  return <ConnectedDataExplorer session={session} />;
}

function ConnectedDataExplorer({ session }: { readonly session: MatchSession }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialPlayerId = searchParams.get("playerId");
  const [filters, setFilters] = useState<MatchFilters>(() => initialPlayerId && /^[1-9][0-9]*$/.test(initialPlayerId)
    ? { playerId: initialPlayerId }
    : {});
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("summary");
  const [eventType, setEventType] = useState("");
  const [itemOnly, setItemOnly] = useState(false);
  const championCatalog = useChampionCatalog(session);
  const players = useSWR(
    ["data-explorer-players", session.organizationId],
    () => listPlayers(session),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  const filterIdentity = JSON.stringify(filters);
  const matches = useSWRInfinite(
    (pageIndex, previousPage: Awaited<ReturnType<typeof listMatches>> | null) => {
      if (previousPage?.nextCursor === null) return null;
      return [
        "tenant-matches",
        session.organizationId,
        filterIdentity,
        pageIndex === 0 ? null : previousPage?.nextCursor ?? null,
      ] as const;
    },
    ([, , , cursor]) => listMatches({ session }, filters, cursor ?? undefined),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  const matchItems = useMemo(
    () => matches.data?.flatMap((page) => page.items) ?? [],
    [matches.data],
  );
  const effectiveMatchId = matchItems.some((match) => match.matchId === selectedMatchId)
    ? selectedMatchId
    : matchItems[0]?.matchId ?? null;
  const detail = useSWR(
    effectiveMatchId ? ["tenant-match-detail", session.organizationId, effectiveMatchId] : null,
    () => getMatch({ session }, effectiveMatchId!),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  const timeline = useSWRInfinite(
    (pageIndex, previousPage: Awaited<ReturnType<typeof listTimelineEvents>> | null) => {
      if (!effectiveMatchId || inspectorTab !== "timeline" || previousPage?.nextCursor === null) return null;
      return [
        "tenant-match-timeline",
        session.organizationId,
        effectiveMatchId,
        eventType,
        itemOnly,
        pageIndex === 0 ? null : previousPage?.nextCursor ?? null,
      ] as const;
    },
    ([, , matchId, selectedEventType, selectedItemOnly, cursor]) => listTimelineEvents(
      { session },
      matchId,
      { ...(selectedEventType ? { eventType: selectedEventType } : {}), itemOnly: selectedItemOnly },
      cursor ?? undefined,
    ),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  const champions = championCatalog.data?.champions ?? [];
  const championsById = useMemo(
    () => new Map((championCatalog.data?.champions ?? []).map((champion) => [champion.championId, champion])),
    [championCatalog.data?.champions],
  );
  const hasNextPage = matches.data?.at(-1)?.nextCursor !== null;
  const timelineEvents = useMemo(
    () => timeline.data?.flatMap((page) => page.items) ?? [],
    [timeline.data],
  );
  const hasNextTimelinePage = timeline.data?.at(-1)?.nextCursor !== null;

  const refresh = async () => {
    await Promise.all([matches.mutate(), detail.mutate(), timeline.mutate()]);
  };

  return (
    <main className="data-page">
      <header className="data-page__header">
        <div><h1>Data Explorer</h1><p>Authorized Match-V5 catalogue</p></div>
        <button className="data-icon-button" type="button" title="Refresh match data" onClick={() => void refresh()}><RefreshCw aria-hidden="true" /></button>
      </header>
      <MatchFiltersForm champions={champions} players={players.data?.items ?? []} filters={filters} onApply={(nextFilters) => {
        setFilters(nextFilters);
        setSelectedMatchId(null);
        setSearchParams(nextFilters.playerId ? { playerId: nextFilters.playerId } : {}, { replace: true });
      }} />
      <div className="data-workspace">
        <section className="match-browser" aria-label="Authorized matches">
          <header><span>Matches</span><strong>{matchItems.length}</strong></header>
          {matches.isLoading ? <BrowserState icon={Clock3} title="Loading matches" /> : null}
          {matches.error ? <BrowserState icon={AlertTriangle} title="Match catalogue unavailable" error /> : null}
          {!matches.isLoading && !matches.error && matchItems.length === 0 ? <EmptyCatalogue hasFilters={Object.keys(filters).length > 0} playerScoped={Boolean(filters.playerId)} /> : null}
          <div className="match-browser__list">
            {matchItems.map((match) => (
              <MatchListItem
                key={match.matchId}
                match={match}
                championsById={championsById}
                selected={match.matchId === effectiveMatchId}
                onSelect={() => { setSelectedMatchId(match.matchId); setInspectorTab("summary"); }}
              />
            ))}
          </div>
          {hasNextPage && matchItems.length > 0 ? <button className="match-browser__more" type="button" disabled={matches.isValidating} onClick={() => void matches.setSize(matches.size + 1)}><ChevronDown aria-hidden="true" /> Load more</button> : null}
        </section>
        <section className="match-inspector" aria-label="Match inspector">
          {!effectiveMatchId ? <InspectorState icon={Database} title="No match selected" detail="Authorized matches will appear here." /> : null}
          {effectiveMatchId && detail.isLoading ? <InspectorState icon={Clock3} title="Loading match detail" /> : null}
          {effectiveMatchId && detail.error ? <InspectorState icon={AlertTriangle} title="Match detail unavailable" detail="The authorization may have expired." error /> : null}
          {detail.data ? (
            <>
              <MatchInspectorHeader match={detail.data} />
              <nav className="match-inspector__tabs" aria-label="Match detail sections">
                {(["summary", "timeline", "quality"] as const).map((tab) => <button key={tab} type="button" aria-pressed={inspectorTab === tab} onClick={() => setInspectorTab(tab)}>{tab}</button>)}
              </nav>
              {inspectorTab === "summary" ? <SummaryView match={detail.data} championsById={championsById} /> : null}
              {inspectorTab === "timeline" ? <TimelineView events={timelineEvents} participants={detail.data.participants} loading={timeline.isLoading} loadingMore={timeline.isValidating && timeline.size > 1} error={Boolean(timeline.error)} eventType={eventType} itemOnly={itemOnly} hasMore={hasNextTimelinePage} onEventType={setEventType} onItemOnly={setItemOnly} onLoadMore={() => void timeline.setSize(timeline.size + 1)} /> : null}
              {inspectorTab === "quality" ? <QualityView match={detail.data} /> : null}
            </>
          ) : null}
        </section>
      </div>
    </main>
  );
}

function MatchFiltersForm({ champions, players, filters, onApply }: { readonly champions: readonly ChampionReference[]; readonly players: readonly AdminPlayer[]; readonly filters: MatchFilters; readonly onApply: (filters: MatchFilters) => void }) {
  return (
    <form key={`${filters.playerId ?? "all"}-${players.length}`} className="match-filters" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const queueId = Number(form.get("queueId"));
      const championId = Number(form.get("championId"));
      const playerId = String(form.get("playerId"));
      const platformId = String(form.get("platformId")).trim().toUpperCase();
      const dateFrom = String(form.get("dateFrom"));
      onApply({
        ...(queueId ? { queueId } : {}),
        ...(championId ? { championId } : {}),
        ...(playerId ? { playerId } : {}),
        ...(platformId ? { platformId } : {}),
        ...(dateFrom ? { dateFrom: new Date(`${dateFrom}T00:00:00.000Z`).toISOString() } : {}),
      });
    }}>
      <label><span>Player</span><select name="playerId" defaultValue={filters.playerId ?? ""}><option value="">All attributed players</option>{players.map((player) => <option key={player.id} value={player.id}>{player.handle}{player.team?.name ? ` · ${player.team.name}` : ""}</option>)}</select></label>
      <label><span>Queue</span><select name="queueId" defaultValue={filters.queueId ?? ""}><option value="">All queues</option><option value="450">ARAM</option><option value="420">Ranked Solo</option><option value="440">Ranked Flex</option></select></label>
      <label><span>Champion</span><select name="championId" defaultValue={filters.championId ?? ""}><option value="">All champions</option>{champions.map((champion) => <option key={champion.championId} value={champion.championId}>{champion.name}</option>)}</select></label>
      <label><span>Platform</span><input name="platformId" defaultValue={filters.platformId ?? ""} placeholder="EUW1" maxLength={8} /></label>
      <label><span>From</span><input name="dateFrom" type="date" defaultValue={filters.dateFrom?.slice(0, 10) ?? ""} /></label>
      <button type="submit"><Filter aria-hidden="true" /> Apply</button>
      <button type="button" title="Clear match filters" onClick={(event) => { event.currentTarget.form?.reset(); onApply({}); }}><XCircle aria-hidden="true" /></button>
    </form>
  );
}

function MatchListItem({ match, championsById, selected, onSelect }: { readonly match: MatchSummary; readonly championsById: ReadonlyMap<number, ChampionReference>; readonly selected: boolean; readonly onSelect: () => void }) {
  const attributedPlayers = match.participants.filter((participant) => participant.player);
  return (
    <button type="button" className={selected ? "match-list-item match-list-item--selected" : "match-list-item"} aria-label={`Inspect ${match.matchId}`} onClick={onSelect}>
      <span className="match-list-item__meta"><strong>{queueName(match.queueId, match.gameMode)}</strong><time>{formatDate(match.gameCreation)}</time></span>
      <span className="match-list-item__identity"><code>{match.matchId}</code><small>{shortPatch(match.gameVersion)} / {formatDuration(match.gameDurationSeconds)}</small></span>
      {attributedPlayers.length > 0 ? <span className="match-list-item__players">{attributedPlayers.map((participant) => <strong key={participant.participantId}>{participant.player!.handle}<small>{participant.player!.teamName ?? "Pro"} / {(participant.player!.role ?? participant.teamPosition) || "Player"}</small></strong>)}</span> : null}
      <span className="match-list-item__teams">
        {[100, 200].map((teamId) => <span key={teamId}>{match.participants.filter((participant) => participant.teamId === teamId).map((participant) => <span className={participant.player ? "match-list-player match-list-player--pro" : "match-list-player"} key={participant.participantId} title={participant.player ? `${participant.player.handle} - ${participant.championName}` : participant.championName}><ChampionPortrait champion={championsById.get(participant.championId)} fallback={participant.championName} size={28} /></span>)}</span>)}
      </span>
    </button>
  );
}

function MatchInspectorHeader({ match }: { readonly match: MatchDetail }) {
  const players = match.participants.flatMap((participant) => participant.player ? [participant.player.handle] : []);
  return <header className="match-inspector__header"><div><span>{queueName(match.queueId, match.gameMode)}</span><h2>{players.length > 0 ? players.join(" vs ") : match.matchId}</h2><p>{match.platformId} / Patch {shortPatch(match.gameVersion)} / {formatDateTime(match.gameCreation)} / {match.matchId}</p></div><div><strong>{formatDuration(match.gameDurationSeconds)}</strong><code title={match.provenance.matchSha256}>{match.provenance.matchSha256.slice(0, 12)}</code></div></header>;
}

function SummaryView({ match, championsById }: { readonly match: MatchDetail; readonly championsById: ReadonlyMap<number, ChampionReference> }) {
  return <div className="match-summary">{[100, 200].map((teamId) => {
    const team = match.teams.find((candidate) => candidate.teamId === teamId);
    const participants = match.participants.filter((participant) => participant.teamId === teamId);
    return <section className={`match-team match-team--${teamId}`} key={teamId}>
      <header><span><strong>{teamId === 100 ? "Blue team" : "Red team"}</strong><small>{team?.win ? "Victory" : "Defeat"}</small></span><span className="match-team__bans"><small>Bans</small>{team?.bans.map((ban) => ban.championId ? <ChampionPortrait key={ban.pickTurn} champion={championsById.get(ban.championId)} fallback={`Ban ${ban.pickTurn}`} size={24} /> : <span key={ban.pickTurn} className="champion-portrait champion-portrait--empty" />)}</span></header>
      <div>{participants.map((participant) => <div className={participant.player ? "match-participant match-participant--pro" : "match-participant"} key={participant.participantId}>
        <ChampionPortrait champion={championsById.get(participant.championId)} fallback={participant.championName} size={38} />
        <span><strong>{participant.player?.handle ?? participant.championName}{participant.player ? <em>PRO</em> : null}</strong><small>{participant.player ? `${participant.championName} / ${(participant.player.role ?? participant.teamPosition) || "Player"}${participant.player.teamName ? ` / ${participant.player.teamName}` : ""}` : participant.teamPosition || participant.individualPosition || `Participant ${participant.participantId}`}</small></span>
        <code>{participant.kills} / {participant.deaths} / {participant.assists}</code>
        <span className="match-participant__items">{participant.items.filter((itemId) => itemId > 0).map((itemId, index) => <img key={`${itemId}-${index}`} src={itemPortraitAssetPath(itemId)} alt={`Item ${itemId}`} width="28" height="28" />)}</span>
      </div>)}</div>
    </section>;
  })}</div>;
}

function TimelineView({ events, participants, loading, loadingMore, error, eventType, itemOnly, hasMore, onEventType, onItemOnly, onLoadMore }: { readonly events: readonly TimelineEvent[]; readonly participants: MatchDetail["participants"]; readonly loading: boolean; readonly loadingMore: boolean; readonly error: boolean; readonly eventType: string; readonly itemOnly: boolean; readonly hasMore: boolean; readonly onEventType: (value: string) => void; readonly onItemOnly: (value: boolean) => void; readonly onLoadMore: () => void }) {
  const participantNames = new Map(participants.map((participant) => [participant.participantId, participant.player?.handle ?? participant.championName]));
  return <div className="match-timeline">
    <div className="timeline-filters"><label><span>Event</span><select value={eventType} onChange={(event) => onEventType(event.target.value)}><option value="">All events</option><option value="ITEM_PURCHASED">Item purchased</option><option value="ITEM_SOLD">Item sold</option><option value="ITEM_DESTROYED">Item destroyed</option><option value="CHAMPION_KILL">Champion kill</option><option value="ELITE_MONSTER_KILL">Elite monster</option><option value="BUILDING_KILL">Building kill</option><option value="SKILL_LEVEL_UP">Skill level up</option></select></label><label className="timeline-toggle"><input type="checkbox" checked={itemOnly} onChange={(event) => onItemOnly(event.target.checked)} /><span>Items only</span></label></div>
    {loading ? <InspectorState icon={Clock3} title="Loading timeline" compact /> : null}
    {error ? <InspectorState icon={AlertTriangle} title="Timeline unavailable" error compact /> : null}
    {!loading && !error && events.length === 0 ? <InspectorState icon={SearchX} title="No matching events" compact /> : null}
    <div className="timeline-events">{events.map((event) => <div className="timeline-event" key={`${event.frameIndex}-${event.eventIndex}`}><time>{formatTimestamp(event.timestampMs)}</time><span className="timeline-event__icon">{event.itemId ? <ShoppingBag aria-hidden="true" /> : <Swords aria-hidden="true" />}</span><span><strong>{humanize(event.eventType)}</strong><small>{eventDescription(event, participantNames)}</small></span>{event.itemId ? <img src={itemPortraitAssetPath(event.itemId)} alt={`Item ${event.itemId}`} width="30" height="30" /> : null}</div>)}</div>
    {hasMore && events.length > 0 ? <button className="timeline-more" type="button" disabled={loadingMore} onClick={onLoadMore}><ChevronDown aria-hidden="true" /> Load more events</button> : null}
  </div>;
}

function QualityView({ match }: { readonly match: MatchDetail }) {
  const quality = match.normalizationQuality;
  if (!quality) return <InspectorState icon={AlertTriangle} title="No quality report" detail="This snapshot has no persisted normalization evaluation." compact />;
  return <div className="match-quality"><header><QualityIcon status={quality.status} /><span><strong>{humanize(quality.status)}</strong><small>{quality.checks.length} checks / evaluated {formatDateTime(quality.evaluatedAt)}</small></span></header><div className="quality-counts">{Object.entries(quality.counts).map(([name, value]) => <span key={name}><small>{humanize(name)}</small><strong>{value}</strong></span>)}</div><div className="quality-checks">{quality.checks.map((check) => <div key={check.name}><QualityIcon status={check.status} /><span><strong>{humanize(check.name)}</strong><small>{check.expectation}</small>{check.details.map((detail) => <p key={detail}>{detail}</p>)}</span><code>{check.status}</code></div>)}</div></div>;
}

function QualityIcon({ status }: { readonly status: "passed" | "warning" | "failed" }) {
  return status === "passed" ? <CheckCircle2 aria-hidden="true" /> : status === "warning" ? <AlertTriangle aria-hidden="true" /> : <XCircle aria-hidden="true" />;
}

function ChampionPortrait({ champion, fallback, size }: { readonly champion: ChampionReference | undefined; readonly fallback: string; readonly size: number }) {
  return champion ? <img className="champion-portrait" src={championPortraitAssetPath(champion.dataDragonId)} alt={champion.name} title={champion.name} width={size} height={size} /> : <span className="champion-portrait champion-portrait--fallback" title={fallback}>{fallback.slice(0, 2).toUpperCase()}</span>;
}

function EmptyCatalogue({ hasFilters, playerScoped }: { readonly hasFilters: boolean; readonly playerScoped: boolean }) {
  if (playerScoped) return <div className="match-empty"><SearchX aria-hidden="true" /><strong>No SoloQ match attributed yet</strong><p>The opponent watchlist is active. Match synchronization starts from a documented, verified Riot ID.</p><Link to="/admin">Review account coverage</Link></div>;
  return <div className="match-empty"><SearchX aria-hidden="true" /><strong>{hasFilters ? "No matches match these filters" : "No authorized matches"}</strong><p>{hasFilters ? "Clear or adjust the current filters." : "Register an active source and queue Match-V5 IDs."}</p>{hasFilters ? null : <Link to="/admin">Open data operations</Link>}</div>;
}

function BrowserState({ icon: Icon, title, error = false }: { readonly icon: typeof Database; readonly title: string; readonly error?: boolean }) {
  return <div className={error ? "match-browser-state match-browser-state--error" : "match-browser-state"}><Icon aria-hidden="true" /><span>{title}</span></div>;
}

function InspectorState({ icon: Icon, title, detail, error = false, compact = false }: { readonly icon: typeof Database; readonly title: string; readonly detail?: string; readonly error?: boolean; readonly compact?: boolean }) {
  return <div className={`${compact ? "inspector-state inspector-state--compact" : "inspector-state"}${error ? " inspector-state--error" : ""}`}><Icon aria-hidden="true" /><strong>{title}</strong>{detail ? <p>{detail}</p> : null}</div>;
}

function IdentityGate({ status, onSignIn }: { readonly status: AuthStatus; readonly onSignIn: () => void }) {
  return <main className="data-page"><div className="inspector-state"><LockKeyhole aria-hidden="true" /><strong>{status === "unconfigured" ? "Identity provider required" : "Sign in to inspect organization data"}</strong><p>Match data is private and organization-scoped.</p>{status === "anonymous" ? <button type="button" onClick={onSignIn}><ShieldCheck aria-hidden="true" /> Sign in</button> : null}</div></main>;
}

const dateFormatter = new Intl.DateTimeFormat("en", { month: "short", day: "2-digit", year: "numeric" });
const dateTimeFormatter = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
function formatDate(value: string) { return dateFormatter.format(new Date(value)); }
function formatDateTime(value: string) { return dateTimeFormatter.format(new Date(value)); }
function formatDuration(seconds: number) { return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`; }
function formatTimestamp(milliseconds: number) { return formatDuration(Math.floor(milliseconds / 1000)); }
function shortPatch(version: string) { return version.split(".").slice(0, 2).join("."); }
function queueName(queueId: number, gameMode: string) { return queueId === 450 ? "ARAM" : queueId === 420 ? "Ranked Solo" : queueId === 440 ? "Ranked Flex" : `${gameMode} / ${queueId}`; }
function humanize(value: string) { return value.toLowerCase().replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase()); }
function eventDescription(event: TimelineEvent, participantNames: ReadonlyMap<number, string>) {
  if (event.participantId) return participantNames.get(event.participantId) ?? `Participant ${event.participantId}`;
  if (event.killerId && event.victimId) return `${participantNames.get(event.killerId) ?? `Participant ${event.killerId}`} defeated ${participantNames.get(event.victimId) ?? `Participant ${event.victimId}`}`;
  if (event.monsterType) return humanize(event.monsterSubType ?? event.monsterType);
  if (event.buildingType) return humanize(event.buildingType);
  return `Frame ${event.frameIndex}`;
}
