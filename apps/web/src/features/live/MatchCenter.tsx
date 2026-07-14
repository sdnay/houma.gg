import { useEffect, useState } from "react";

import { Activity, Building2, CalendarDays, Globe2, LockKeyhole, LogIn, Radio, RefreshCw, ShieldCheck, Swords } from "lucide-react";
import useSWR from "swr";

import { listProMatches, type ProMatch, type ProMatchPage, type ProMatchRegion, type ProMatchView } from "../../api/proMatches";
import type { AuthStatus } from "../../auth/authContext";

interface Props {
  readonly organizationId: string | null;
  readonly accessToken: string | null;
  readonly authStatus: AuthStatus;
  readonly onSignIn: () => void;
}

const regions: readonly { id: "ALL" | ProMatchRegion; label: string }[] = [
  { id: "ALL", label: "All regions" }, { id: "EMEA", label: "EMEA" },
  { id: "KOREA", label: "Korea" }, { id: "CHINA", label: "China" },
  { id: "AMERICAS", label: "Americas" }, { id: "PACIFIC", label: "Pacific" },
  { id: "INTERNATIONAL", label: "International" },
];

export default function MatchCenter(props: Props) {
  const [view, setView] = useState<ProMatchView>("club");
  const [region, setRegion] = useState<"ALL" | ProMatchRegion>("ALL");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const session = props.organizationId && props.accessToken
    ? { organizationId: props.organizationId, accessToken: props.accessToken }
    : null;
  const catalog = useSWR(
    session ? ["pro-matches", session.organizationId, view, region] : null,
    () => listProMatches(session!, { view, ...(region === "ALL" ? {} : { region }) }),
    { revalidateOnFocus: false, refreshInterval: view === "live" ? 15_000 : 60_000 },
  );
  const selected = catalog.data?.items.find((match) => match.id === selectedId)
    ?? catalog.data?.items[0]
    ?? null;

  useEffect(() => {
    if (selected && selected.id !== selectedId) setSelectedId(selected.id);
    if (!selected && selectedId !== null) setSelectedId(null);
  }, [selected, selectedId]);

  if (!session) return <IdentityState status={props.authStatus} onSignIn={props.onSignIn} />;

  return <main className="live-page">
    <header className="live-page__header">
      <div><span>Professional operations</span><h1>Match Center</h1><p>{catalog.data?.linkedClub?.name ?? "Global professional schedule"}</p></div>
      <button className="live-refresh" type="button" title="Refresh match schedule" onClick={() => void catalog.mutate()}><RefreshCw className={catalog.isLoading || catalog.isValidating ? "spin" : undefined} aria-hidden="true" /></button>
    </header>
    <div className="live-toolbar">
      <div className="live-view-switch" role="tablist" aria-label="Match view">
        <ViewButton active={view === "club"} icon={Building2} label="My club" onClick={() => setView("club")} />
        <ViewButton active={view === "live"} icon={Radio} label="Live now" onClick={() => setView("live")} />
        <ViewButton active={view === "global"} icon={Globe2} label="Global" onClick={() => setView("global")} />
      </div>
      <label className="live-region-filter"><span>Region</span><select value={region} onChange={(event) => setRegion(event.target.value as "ALL" | ProMatchRegion)}>{regions.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}</select></label>
      <div className="live-data-health">
        <OpenDataStatus coverage={catalog.data?.openData} />
        <ProviderStatus status={catalog.data?.providerStatus} timestamp={catalog.data?.lastSynchronizedAt ?? null} />
      </div>
    </div>
    <section className="live-workspace">
      <div className="live-match-browser">
        <header><strong>{catalog.data?.items.length ?? 0} matches</strong><span>{view === "live" ? "15s refresh" : "60s refresh"}</span></header>
        {catalog.isLoading ? <MatchListState icon={RefreshCw} title="Loading schedule" spin /> : null}
        {catalog.error ? <MatchListState icon={Activity} title="Schedule unavailable" /> : null}
        {!catalog.isLoading && !catalog.error && catalog.data?.items.length === 0 ? <MatchListState icon={view === "live" ? Radio : CalendarDays} title={emptyTitle(view, catalog.data.providerStatus, Boolean(catalog.data.linkedClub))} /> : null}
        <div className="live-match-list">{catalog.data?.items.map((match) => <MatchRow match={match} selected={selected?.id === match.id} onSelect={() => setSelectedId(match.id)} key={match.id} />)}</div>
      </div>
      <div className="live-match-inspector">
        {selected ? <MatchDetail match={selected} /> : <div className="live-inspector-empty"><Swords aria-hidden="true" /><strong>No match selected</strong><small>Schedule data will appear here.</small></div>}
      </div>
    </section>
  </main>;
}

function ViewButton({ active, icon: Icon, label, onClick }: { readonly active: boolean; readonly icon: typeof Building2; readonly label: string; readonly onClick: () => void }) { return <button type="button" role="tab" aria-selected={active} onClick={onClick}><Icon aria-hidden="true" /><span>{label}</span></button>; }

function ProviderStatus({ status, timestamp }: { readonly status: "ready" | "syncing" | "awaiting_provider" | "degraded" | undefined; readonly timestamp: string | null }) {
  const label = status === "ready" ? "Feed ready" : status === "degraded" ? "Feed delayed" : status === "awaiting_provider" ? "Provider pending" : "Synchronizing";
  return <span className={`live-provider live-provider--${status ?? "syncing"}`}><i /> <span><strong>{label}</strong><small>{timestamp ? relativeTime(timestamp) : "No sync yet"}</small></span></span>;
}

function OpenDataStatus({ coverage }: { readonly coverage: ProMatchPage["openData"] | undefined }) {
  const label = coverage?.status === "ready" ? "Open data ready" : coverage?.status === "degraded" ? "Open data delayed" : coverage?.status === "awaiting_import" ? "Open data queued" : "Importing open data";
  const detail = coverage?.gameCount ? `${coverage.gameCount.toLocaleString("en")} pro games / no account` : "Free public history";
  return <span className={`live-provider live-provider--${coverage?.status ?? "syncing"}`} title="Oracle's Elixir public dataset"><i /> <span><strong>{label}</strong><small>{detail}</small></span></span>;
}

function MatchRow({ match, selected, onSelect }: { readonly match: ProMatch; readonly selected: boolean; readonly onSelect: () => void }) {
  const [first, second] = match.opponents;
  return <button className={selected ? "live-match-row live-match-row--selected" : "live-match-row"} type="button" onClick={onSelect}>
    <span className="live-match-row__meta"><strong>{match.league?.name ?? "Professional"}</strong><small>{match.status === "running" ? "LIVE" : formatSchedule(match.scheduledAt)}</small></span>
    <MatchTeam team={first} compact /><span className="live-match-row__score">{score(first)} - {score(second)}</span><MatchTeam team={second} compact reverse />
    <span className={`live-feed-mark live-feed-mark--${match.draftFeedCapability}`} title={draftFeedLabel(match.draftFeedCapability)}><i /></span>
  </button>;
}

function MatchDetail({ match }: { readonly match: ProMatch }) {
  const [first, second] = match.opponents;
  return <>
    <header className="live-detail__header"><span>{match.catalogRegion} / {match.league?.name ?? "Professional"}</span><strong className={`live-status live-status--${match.status}`}>{statusLabel(match.status)}</strong></header>
    <div className="live-detail__teams"><MatchTeam team={first} /><span><strong>{score(first)} - {score(second)}</strong><small>{seriesFormat(match)}</small></span><MatchTeam team={second} reverse /></div>
    <div className="live-detail__context"><div><small>Scheduled</small><strong>{formatSchedule(match.scheduledAt, true)}</strong></div><div><small>Competition</small><strong>{match.tournamentName ?? match.seriesName ?? match.league?.name ?? "-"}</strong></div><div><small>Provider</small><strong>{match.provider === "grid" ? "GRID" : "PandaScore"}</strong></div></div>
    <section className={`live-draft-feed live-draft-feed--${match.draftFeedCapability}`}>
      <header><span><i /><small>Draft feed</small><strong>{draftFeedLabel(match.draftFeedCapability)}</strong></span>{match.draftFeedCapability === "ordered_actions" ? <ShieldCheck aria-hidden="true" /> : <Activity aria-hidden="true" />}</header>
      <p>{draftFeedDetail(match.draftFeedCapability)}</p>
    </section>
    <footer className="live-detail__footer"><span>Last provider update</span><strong>{relativeTime(match.lastSeenAt)}</strong></footer>
  </>;
}

function MatchTeam({ team, compact = false, reverse = false }: { readonly team: ProMatch["opponents"][number] | undefined; readonly compact?: boolean; readonly reverse?: boolean }) { return <span className={`${compact ? "live-team live-team--compact" : "live-team"}${reverse ? " live-team--reverse" : ""}`}><span className="live-team__logo">{team?.acronym ?? team?.name.slice(0, 2) ?? "TBD"}{team?.imageUrl ? <img alt="" src={team.imageUrl} /> : null}</span><strong>{team?.name ?? "To be determined"}</strong></span>; }
function MatchListState({ icon: Icon, title, spin = false }: { readonly icon: typeof Radio; readonly title: string; readonly spin?: boolean }) { return <div className="live-list-state"><Icon className={spin ? "spin" : undefined} aria-hidden="true" /><strong>{title}</strong></div>; }
function IdentityState({ status, onSignIn }: { readonly status: AuthStatus; readonly onSignIn: () => void }) { return <main className="live-page live-page--gate"><LockKeyhole aria-hidden="true" /><strong>{status === "unconfigured" ? "Identity provider required" : "Sign in to open Match Center"}</strong>{status !== "unconfigured" ? <button className="primary-button" type="button" onClick={onSignIn}><LogIn aria-hidden="true" />Sign in</button> : null}</main>; }
function score(team: ProMatch["opponents"][number] | undefined) { return team?.score ?? 0; }
function seriesFormat(match: ProMatch) { return match.numberOfGames > 1 ? `Best of ${match.numberOfGames}` : "Best of 1"; }
function statusLabel(status: ProMatch["status"]) { return ({ not_started: "Upcoming", running: "Live", finished: "Finished", canceled: "Canceled", postponed: "Postponed" } as const)[status]; }
function draftFeedLabel(capability: ProMatch["draftFeedCapability"]) { return ({ none: "Unavailable", champion_state: "Champion state only", ordered_actions: "Ordered pick / ban live" } as const)[capability]; }
function draftFeedDetail(capability: ProMatch["draftFeedCapability"]) { return ({ none: "This competition has no live data feed attached.", champion_state: "Selected champions become available with the in-game feed; ordered draft actions are not supplied.", ordered_actions: "Picks, bans and action order are supplied by the authorized live source." } as const)[capability]; }
function emptyTitle(view: ProMatchView, status: string, hasClub: boolean) { if (status === "awaiting_provider") return "Professional feed awaiting platform provider"; if (view === "club" && !hasClub) return "Select the organization club in Administration"; if (view === "live") return "No professional matches live now"; return "No scheduled matches in this view"; }
function formatSchedule(value: string | null, long = false) { if (!value) return "Schedule pending"; return new Intl.DateTimeFormat("en-GB", long ? { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value)); }
function relativeTime(value: string) { const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000); const formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" }); if (Math.abs(seconds) < 60) return formatter.format(seconds, "second"); const minutes = Math.round(seconds / 60); if (Math.abs(minutes) < 60) return formatter.format(minutes, "minute"); return formatter.format(Math.round(minutes / 60), "hour"); }
