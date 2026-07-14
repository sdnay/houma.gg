import { useMemo, useState, type FormEvent } from "react";

import { Bot, Database, FileSearch, Hammer, LockKeyhole, RefreshCw, ScanSearch, Sparkles } from "lucide-react";
import useSWR from "swr";

import { createAgentReport, listAgentRuns, type AgentReportInput, type AgentRun, type AgentType } from "../../api/agents";
import type { DraftSessionSummary } from "../../api/draftSessions";
import type { OrganizationTeam } from "../../api/organizations";
import type { AuthStatus } from "../../auth/authContext";

const agents: readonly { id: AgentType; label: string; description: string; icon: typeof Bot }[] = [
  { id: "meta", label: "Meta", description: "Patch priorities", icon: Sparkles },
  { id: "scout", label: "Scout", description: "Opponent patterns", icon: ScanSearch },
  { id: "draft", label: "Draft", description: "Top 3 branches", icon: FileSearch },
  { id: "build", label: "Build", description: "Contextual items", icon: Hammer },
];

interface Props { readonly organizationId: string | null; readonly accessToken: string | null; readonly authStatus: AuthStatus; readonly teams: readonly OrganizationTeam[]; readonly sessions: readonly DraftSessionSummary[] }

export default function AgentWorkspace(props: Props) {
  const [agent, setAgent] = useState<AgentType>("meta");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const connection = props.organizationId && props.accessToken ? { organizationId: props.organizationId, accessToken: props.accessToken } : null;
  const runs = useSWR(connection ? ["agent-runs", connection.organizationId] : null, () => listAgentRuns(connection!), { revalidateOnFocus: false });
  const selected = useMemo(() => runs.data?.items.find((run) => run.id === selectedId) ?? runs.data?.items[0] ?? null, [runs.data?.items, selectedId]);

  if (!connection) return <main className="agents-page"><div className="agents-state"><LockKeyhole aria-hidden="true" /><strong>{props.authStatus === "unconfigured" ? "Identity provider required" : "Sign in to run organization agents"}</strong><p>Agents only consume private, authorized organization evidence.</p></div></main>;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(null); setRunning(true);
    const data = new FormData(event.currentTarget);
    const input = buildInput(agent, data);
    try { const run = await createAgentReport(connection, input); await runs.mutate(); setSelectedId(run.id); } catch (cause) { setError(cause instanceof Error ? cause.message : "Agent run failed"); } finally { setRunning(false); }
  };
  return <main className="agents-page">
    <header className="agents-page__header"><div><h1>Specialized LoL agents</h1><p>Evidence-bound analysis / deterministic contract v1</p></div><button className="admin-icon-button" type="button" title="Refresh agent runs" onClick={() => void runs.mutate()}><RefreshCw aria-hidden="true" /></button></header>
    <div className="agents-layout">
      <aside className="agent-controls">
        <div className="agent-selector" role="tablist" aria-label="Agent type">{agents.map(({ id, label, description, icon: Icon }) => <button role="tab" aria-selected={agent === id} className={agent === id ? "agent-selector__item agent-selector__item--active" : "agent-selector__item"} type="button" key={id} onClick={() => setAgent(id)}><Icon aria-hidden="true" /><span><strong>{label}</strong><small>{description}</small></span></button>)}</div>
        <form className="agent-run-form" onSubmit={(event) => void submit(event)}>
          {(agent === "meta" || agent === "scout") ? <label><span>Patch</span><input name="patch" defaultValue="16.13" pattern="[0-9]+\.[0-9]+" required /></label> : null}
          {agent === "meta" ? <label><span>Role</span><select name="role"><option value="">All roles</option>{["TOP", "JGL", "MID", "BOT", "SUP"].map((role) => <option key={role}>{role}</option>)}</select></label> : null}
          {agent === "scout" ? <label><span>Opponent team</span><select name="teamId" required><option value="">Select a team</option>{props.teams.map((team) => <option value={team.id} key={team.id}>{team.name}</option>)}</select></label> : null}
          {(agent === "draft" || agent === "build") ? <label><span>Draft session</span><select name="draftSessionId" required><option value="">Select a session</option>{props.sessions.map((session) => <option value={session.id} key={session.id}>{session.name} / {session.patch}</option>)}</select></label> : null}
          <button type="submit" disabled={running}><Bot aria-hidden="true" />{running ? "Running" : "Run agent"}</button>
        </form>
        {error ? <div className="agent-error" role="alert">{error}</div> : null}
        <div className="agent-history"><header><strong>Run history</strong><span>{runs.data?.items.length ?? 0}</span></header>{runs.data?.items.map((run) => <button className={selected?.id === run.id ? "agent-history__item agent-history__item--active" : "agent-history__item"} type="button" key={run.id} onClick={() => setSelectedId(run.id)}><strong>{run.agent}</strong><span>{formatDate(run.createdAt)}</span><code>{run.inputSha256.slice(0, 8)}</code></button>)}</div>
      </aside>
      <section className="agent-report" aria-label="Agent report">{selected ? <Report run={selected} /> : <div className="agents-state"><Database aria-hidden="true" /><strong>No agent report yet</strong><p>Run an agent to create a sourced analysis.</p></div>}</section>
    </div>
  </main>;
}

function Report({ run }: { readonly run: AgentRun }) { return <><header className="agent-report__header"><div><span>{run.agent} agent / contract evaluation {run.report.evaluation.status}</span><h2>{run.report.recommendation}</h2></div><strong>{Math.round(run.report.confidence * 100)}% confidence</strong></header><div className="agent-statements">{run.report.statements.map((statement) => <article key={statement.id}><span className={`agent-classification agent-classification--${statement.classification}`}>{statement.classification}</span><p>{statement.text}</p><small>{Math.round(statement.confidence * 100)}% / {statement.evidenceIds.join(", ")}</small></article>)}</div><ReportList title="Assumptions" items={run.report.assumptions} /><ReportList title="Risks" items={run.report.risks} /><ReportList title="Alternatives" items={run.report.alternatives} /><section className="agent-evidence"><h3>Evidence and provenance</h3>{run.report.evidence.map((evidence) => <div key={evidence.id}><Database aria-hidden="true" /><span><strong>{evidence.source}</strong><small>{evidence.locator}</small></span><code title={evidence.payloadSha256}>{evidence.payloadSha256.slice(0, 12)}</code><span><strong>{evidence.modelVersion ?? "No model"}</strong><small>{evidence.freshness} / {formatDate(evidence.observedAt)}</small></span></div>)}</section><footer className="agent-report__footer"><code>{run.promptVersion} / {run.promptSha256.slice(0, 12)}</code><span>{run.contractVersion} / citations {Math.round(run.report.evaluation.metrics.citationCoverage * 100)}%</span></footer></>; }
function ReportList({ title, items }: { readonly title: string; readonly items: readonly string[] }) { return <section className="agent-report-list"><h3>{title}</h3>{items.length ? <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul> : <p>None declared.</p>}</section>; }
function buildInput(agent: AgentType, data: FormData): AgentReportInput { if (agent === "meta") { const role = String(data.get("role")); return role ? { agent, patch: String(data.get("patch")), role: role as "TOP" | "JGL" | "MID" | "BOT" | "SUP" } : { agent, patch: String(data.get("patch")) }; } if (agent === "scout") return { agent, patch: String(data.get("patch")), teamId: String(data.get("teamId")) }; return { agent, draftSessionId: String(data.get("draftSessionId")) }; }
const dateFormatter = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
function formatDate(value: string) { return dateFormatter.format(new Date(value)); }
