import { useMemo, useState } from "react";

import { Activity, Database, LockKeyhole, LogIn, RefreshCw, ShieldCheck } from "lucide-react";
import useSWR from "swr";

import {
  AnalyticsApiError,
  fetchChampionBaseline,
  type ChampionBaselineMetric,
  type ChampionRole,
} from "../../api/analytics";
import {
  officialChampionPortraitPath,
  type ChampionReference,
  type ReferenceSession,
} from "../../api/reference";
import type { AuthStatus } from "../../auth/authContext";
import { DATA_DRAGON_PATCH } from "../../config/dataDragon";
import { useChampionCatalog } from "../champions/useChampionCatalog";

const patch = DATA_DRAGON_PATCH;
const roleOptions: readonly { readonly label: string; readonly value: ChampionRole | null }[] = [
  { label: "All", value: null },
  { label: "Top", value: "TOP" },
  { label: "Jungle", value: "JGL" },
  { label: "Mid", value: "MID" },
  { label: "Bot", value: "BOT" },
  { label: "Support", value: "SUP" },
];

interface MetaDashboardProps {
  readonly session: ReferenceSession | null;
  readonly authStatus: AuthStatus;
  readonly onSignIn: () => void;
}

export default function MetaDashboard({ session, authStatus, onSignIn }: MetaDashboardProps) {
  const [role, setRole] = useState<ChampionRole | null>(null);
  const catalog = useChampionCatalog(session);
  const baseline = useSWR(
    session ? ["champion-baseline", session.organizationId, patch, role ?? "ALL"] : null,
    () => role
      ? fetchChampionBaseline({ session: session!, patch, role })
      : fetchChampionBaseline({ session: session!, patch }),
    { dedupingInterval: 60_000, revalidateOnFocus: false, shouldRetryOnError: false },
  );
  const championsById = useMemo(
    () => new Map((catalog.data?.champions ?? []).map((champion) => [champion.championId, champion])),
    [catalog.data?.champions],
  );

  const resultCount = baseline.data?.items.length ?? 0;
  return (
    <main className="meta-page">
      <header className="meta-page__header">
        <div>
          <h1>Meta Intelligence</h1>
          <p>Patch {patch} signals, updated automatically from eligible match data</p>
        </div>
        <RunProvenance data={baseline.data} />
      </header>

      {baseline.data ? <MetaCoverage data={baseline.data} /> : null}

      <div className="meta-page__toolbar">
        <div className="meta-role-filter" role="group" aria-label="Role filter">
          {roleOptions.map((option) => (
            <button
              className={option.value === role ? "meta-role-filter__item meta-role-filter__item--active" : "meta-role-filter__item"}
              key={option.label}
              type="button"
              aria-pressed={option.value === role}
              onClick={() => setRole(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <span className="meta-page__result-count" aria-live="polite">{resultCount} ranked</span>
      </div>

      <section className="meta-page__body" aria-label="Champion meta ranking">
        {!session ? <IdentityState authStatus={authStatus} onSignIn={onSignIn} /> : null}
        {session && (baseline.isLoading || catalog.isLoading) ? <MetaSkeleton /> : null}
        {session && (baseline.error || catalog.error) ? (
          <MetaState
            icon={RefreshCw}
            title={baseline.error instanceof AnalyticsApiError && baseline.error.status === 404
              ? "Building the first meta snapshot"
              : "Meta data is temporarily unavailable"}
          >
            <p>{baseline.error instanceof AnalyticsApiError && baseline.error.status === 404
              ? "The data service will publish this view as soon as the first eligible games are processed."
              : "The last published snapshot is not reachable right now."}</p>
            <button type="button" onClick={() => { void baseline.mutate(); void catalog.mutate(); }}>
              <RefreshCw aria-hidden="true" /> Retry
            </button>
          </MetaState>
        ) : null}
        {session && !baseline.isLoading && !catalog.isLoading && !baseline.error && !catalog.error && resultCount === 0 ? (
          <MetaState icon={Database} title="No eligible games yet">
            <p>Ingestion is active. This view will fill itself as patch {patch} games become available.</p>
          </MetaState>
        ) : null}
        {session && baseline.data && !baseline.error && !catalog.error && resultCount > 0 ? (
          <MetaTable items={baseline.data.items} championsById={championsById} role={role} />
        ) : null}
      </section>
    </main>
  );
}

function RunProvenance({ data }: { readonly data: Awaited<ReturnType<typeof fetchChampionBaseline>> | undefined }) {
  return (
    <div className="meta-page__provenance">
      <Activity aria-hidden="true" />
      <span>{data ? "Automatic snapshot" : "Connecting to match data"}</span>
      {data ? <strong>{formatRelativeTime(data.run.createdAt)}</strong> : null}
    </div>
  );
}

function MetaCoverage({ data }: { readonly data: Awaited<ReturnType<typeof fetchChampionBaseline>> }) {
  const confidence = confidenceLabel(data.run.sourceMatchCount);
  return (
    <section className="meta-coverage" aria-label="Meta coverage">
      <div><Database aria-hidden="true" /><span><small>Match coverage</small><strong>{data.run.sourceMatchCount.toLocaleString("en")} {data.run.sourceMatchCount === 1 ? "game" : "games"}</strong></span></div>
      <div><RefreshCw aria-hidden="true" /><span><small>Last refresh</small><strong>{formatRelativeTime(data.run.createdAt)}</strong></span></div>
      <div><ShieldCheck aria-hidden="true" /><span><small>Signal confidence</small><strong>{confidence.label}</strong></span><em data-level={confidence.level}>{confidence.detail}</em></div>
    </section>
  );
}

function IdentityState({ authStatus, onSignIn }: { readonly authStatus: AuthStatus; readonly onSignIn: () => void }) {
  if (authStatus === "loading") return <MetaSkeleton />;
  return (
    <MetaState icon={LockKeyhole} title={authStatus === "unconfigured" ? "Identity provider required" : "Sign in to view organization analytics"}>
      <p>Meta results are organization-scoped and never exposed through the public champion catalog.</p>
      {authStatus === "anonymous" ? (
        <button type="button" onClick={onSignIn}><LogIn aria-hidden="true" /> Sign in</button>
      ) : null}
    </MetaState>
  );
}

function MetaState({
  icon: Icon,
  title,
  children,
}: {
  readonly icon: typeof Database;
  readonly title: string;
  readonly children?: React.ReactNode;
}) {
  return (
    <div className="meta-page__state">
      <Icon aria-hidden="true" />
      <strong>{title}</strong>
      {children}
    </div>
  );
}

function MetaTable({
  items,
  championsById,
  role,
}: {
  readonly items: readonly ChampionBaselineMetric[];
  readonly championsById: ReadonlyMap<number, ChampionReference>;
  readonly role: ChampionRole | null;
}) {
  return (
    <div className="meta-table" role="table" aria-label="Champion priority ranking">
      <div className="meta-table__header" role="row">
        <span role="columnheader">Champion</span>
        <span role="columnheader">Priority</span>
        <span data-column="presence" role="columnheader">Presence</span>
        <span data-column="pick" role="columnheader">Pick</span>
        <span data-column="ban" role="columnheader">Ban</span>
        <span role="columnheader">Smoothed win</span>
        <span data-column="sample" role="columnheader">Sample</span>
      </div>
      {items.map((metric, index) => (
        <MetaRow
          champion={championsById.get(metric.championId)}
          index={index}
          key={metric.championId}
          metric={metric}
          role={role}
        />
      ))}
    </div>
  );
}

function MetaRow({
  champion,
  index,
  metric,
  role,
}: {
  readonly champion: ChampionReference | undefined;
  readonly index: number;
  readonly metric: ChampionBaselineMetric;
  readonly role: ChampionRole | null;
}) {
  const isPatchMetric = "presenceRate" in metric;
  const priority = isPatchMetric ? metric.priority.meta : metric.priority.role;
  const sample = isPatchMetric ? metric.sample.teamOpportunities : metric.sample.roleOpportunities;
  return (
    <div className="meta-table__row" role="row">
      <span className="meta-champion" role="cell">
        <b>{index + 1}</b>
        <span className="meta-champion__portrait">
          <span aria-hidden="true">{champion?.name.slice(0, 2).toUpperCase() ?? metric.championId}</span>
          {champion ? (
            <img
              alt=""
              decoding="async"
              height="42"
              loading={index < 16 ? "eager" : "lazy"}
              src={officialChampionPortraitPath(champion)}
              width="42"
              onError={(event) => { event.currentTarget.hidden = true; }}
            />
          ) : null}
        </span>
        <span><strong>{champion?.name ?? `Champion ${metric.championId}`}</strong><small>{role ?? "ALL ROLES"}</small></span>
      </span>
      <strong className="meta-score" role="cell">{formatScore(priority)}</strong>
      <MetricCell column="presence" value={isPatchMetric ? formatRate(metric.presenceRate) : "—"} />
      <MetricCell column="pick" value={formatRate(metric.pickRate)} />
      <MetricCell column="ban" value={isPatchMetric ? formatRate(metric.banRate) : "—"} />
      <span className="meta-win-rate" role="cell">
        <strong>{formatRate(metric.posteriorWinRate)}</strong>
        <small>{formatInterval(metric.winRateInterval.lower, metric.winRateInterval.upper)}</small>
      </span>
      <span data-column="sample" role="cell">{sample}</span>
    </div>
  );
}

function MetricCell({ column, value }: { readonly column: string; readonly value: string }) {
  return <span data-column={column} role="cell">{value}</span>;
}

function MetaSkeleton() {
  return (
    <div className="meta-table meta-table--skeleton" aria-label="Loading statistical baseline">
      {Array.from({ length: 8 }, (_, index) => <i aria-hidden="true" key={index} />)}
    </div>
  );
}

const percentFormatter = new Intl.NumberFormat("en", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
const scoreFormatter = new Intl.NumberFormat("en", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function formatRate(value: number): string {
  return percentFormatter.format(value);
}

function formatScore(value: number): string {
  return scoreFormatter.format(value);
}

function formatInterval(lower: number, upper: number): string {
  return `${formatRate(lower)}–${formatRate(upper)}`;
}

function confidenceLabel(matchCount: number): { readonly label: string; readonly detail: string; readonly level: string } {
  if (matchCount >= 500) return { label: "Strong", detail: "Decision-grade", level: "strong" };
  if (matchCount >= 100) return { label: "Established", detail: "Useful trend", level: "established" };
  if (matchCount >= 20) return { label: "Developing", detail: "Read with context", level: "developing" };
  return { label: "Early signal", detail: "Small sample", level: "early" };
}

function formatRelativeTime(value: string): string {
  const elapsed = Date.now() - new Date(value).getTime();
  if (elapsed < 60_000) return "Just now";
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m ago`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h ago`;
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(new Date(value));
}
