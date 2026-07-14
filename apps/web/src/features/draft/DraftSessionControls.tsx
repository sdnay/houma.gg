import { useDeferredValue, useState, type FormEvent } from "react";
import { Plus, Settings2, X } from "lucide-react";
import useSWR from "swr";

import { fetchClubProfile, fetchEsportsTeamScoutingContext, listEsportsTeams } from "../../api/club";
import type { CreateDraftSessionInput, DraftSessionSummary, SeriesFormat } from "../../api/draftSessions";
import type { CreateDraftSeriesInput, DraftSeries } from "../../api/draftSeries";
import type { OrganizationTeam } from "../../api/organizations";
import type { PatchRegistryEntry, ReferenceSession } from "../../api/reference";
import { DATA_DRAGON_PATCH } from "../../config/dataDragon";

interface DraftSessionControlsProps {
  readonly sessions: readonly DraftSessionSummary[];
  readonly teams: readonly OrganizationTeam[];
  readonly organizationName: string;
  readonly series: readonly DraftSeries[];
  readonly patches: readonly PatchRegistryEntry[];
  readonly patchesLoading: boolean;
  readonly selectedId: string | null;
  readonly enabled: boolean;
  readonly referenceSession: ReferenceSession | null;
  readonly onSelect: (id: string) => void;
  readonly onCreate: (input: CreateDraftSessionInput) => Promise<unknown>;
  readonly onCreateSeries: (input: CreateDraftSeriesInput) => Promise<DraftSeries>;
}

interface SessionForm {
  readonly name: string;
  readonly mode: CreateDraftSessionInput["mode"];
  readonly patch: string;
  readonly seriesFormat: SeriesFormat;
  readonly gameNumber: number;
  readonly ourTeamId: string;
  readonly ourTeamName: string;
  readonly opponentName: string;
  readonly opponentEsportsTeamId: string;
  readonly activeSide: CreateDraftSessionInput["activeSide"];
  readonly firstPickSide: CreateDraftSessionInput["firstPickSide"];
  readonly fearlessSeriesId: string;
  readonly seriesName: string;
}

const initialForm: SessionForm = {
  name: "",
  mode: "live",
  patch: DATA_DRAGON_PATCH,
  seriesFormat: "BO3",
  gameNumber: 1,
  ourTeamId: "",
  ourTeamName: "Our team",
  opponentName: "",
  opponentEsportsTeamId: "",
  activeSide: "blue",
  firstPickSide: "blue",
  fearlessSeriesId: "new",
  seriesName: "",
};

export function DraftSessionControls({ sessions, teams, organizationName, series, patches, patchesLoading, selectedId, enabled, referenceSession, onSelect, onCreate, onCreateSeries }: DraftSessionControlsProps) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(initialForm);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opponentQuery, setOpponentQuery] = useState("");
  const deferredOpponentQuery = useDeferredValue(opponentQuery.trim());
  const club = useSWR(
    referenceSession ? ["draft-club-profile", referenceSession.organizationId] : null,
    () => fetchClubProfile(referenceSession!),
    { revalidateOnFocus: false },
  );
  const catalog = useSWR(
    referenceSession && club.data
      ? ["draft-opponent-catalog", referenceSession.organizationId, club.data.team?.catalogRegion ?? "all", deferredOpponentQuery]
      : null,
    () => {
      const query = deferredOpponentQuery.length >= 2 ? deferredOpponentQuery : undefined;
      if (club.data?.team?.catalogRegion) {
        return query
          ? listEsportsTeams(referenceSession!, { region: club.data.team.catalogRegion, query })
          : listEsportsTeams(referenceSession!, { region: club.data.team.catalogRegion });
      }
      return query ? listEsportsTeams(referenceSession!, { query }) : listEsportsTeams(referenceSession!);
    },
    { revalidateOnFocus: false },
  );
  const opponentContext = useSWR(
    referenceSession && form.opponentEsportsTeamId
      ? ["draft-opponent-context", referenceSession.organizationId, form.opponentEsportsTeamId, form.patch]
      : null,
    () => fetchEsportsTeamScoutingContext(referenceSession!, form.opponentEsportsTeamId, form.patch),
    { revalidateOnFocus: false },
  );
  const opponents = (catalog.data?.items ?? []).filter((team) => team.id !== club.data?.team?.id);

  const openDialog = () => {
    const defaultTeam = teams[0];
    const defaultPatch = patches[0]?.analyticalPatch ?? DATA_DRAGON_PATCH;
    const clubName = club.data?.team?.name;
    setForm(defaultTeam
      ? { ...initialForm, patch: defaultPatch, ourTeamId: defaultTeam.id, ourTeamName: clubName ?? defaultTeam.name }
      : { ...initialForm, patch: defaultPatch, ourTeamName: clubName ?? organizationName });
    setError(null);
    setOpponentQuery("");
    setOpen(true);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    let ourTeam = { id: form.ourTeamId || null, name: form.ourTeamName.trim() };
    let opponent = { id: null as string | null, esportsTeamId: form.opponentEsportsTeamId || null, name: form.opponentName.trim() };
    try {
      let seriesId: string | null = null;
      let patch = form.patch;
      let seriesFormat = form.seriesFormat;
      if (form.mode === "fearless") {
        const existing = series.find((candidate) => candidate.id === form.fearlessSeriesId);
        const fearlessSeries = existing ?? await onCreateSeries({
          name: form.seriesName.trim() || `${ourTeam.name} vs ${opponent.name}`,
          patch: form.patch,
          seriesFormat: form.seriesFormat === "BO5" ? "BO5" : "BO3",
          ruleset: "full_fearless_global_v1",
          teamAId: ourTeam.id,
          teamAName: ourTeam.name,
          teamBId: opponent.id,
          teamBName: opponent.name,
        });
        seriesId = fearlessSeries.id;
        patch = fearlessSeries.patch;
        seriesFormat = fearlessSeries.seriesFormat;
        const teamAIsOurs = fearlessSeries.teamA.id
          ? teams.some((team) => team.id === fearlessSeries.teamA.id)
          : fearlessSeries.teamA.name === form.ourTeamName;
        ourTeam = teamAIsOurs ? fearlessSeries.teamA : fearlessSeries.teamB;
        const seriesOpponent = teamAIsOurs ? fearlessSeries.teamB : fearlessSeries.teamA;
        opponent = { ...seriesOpponent, esportsTeamId: seriesOpponent.name === form.opponentName ? form.opponentEsportsTeamId || null : null };
      }
      await onCreate({
        name: form.name.trim() || `${ourTeam.name} vs ${opponent.name}`,
        mode: form.mode,
        patch,
        seriesFormat,
        gameNumber: form.gameNumber,
        seriesId,
        blueTeamId: form.activeSide === "blue" ? ourTeam.id : opponent.id,
        blueEsportsTeamId: form.activeSide === "blue" ? club.data?.team?.id ?? null : opponent.esportsTeamId,
        blueTeamName: form.activeSide === "blue" ? ourTeam.name : opponent.name,
        redTeamId: form.activeSide === "red" ? ourTeam.id : opponent.id,
        redEsportsTeamId: form.activeSide === "red" ? club.data?.team?.id ?? null : opponent.esportsTeamId,
        redTeamName: form.activeSide === "red" ? ourTeam.name : opponent.name,
        activeSide: form.activeSide,
        firstPickSide: form.firstPickSide,
      });
      setOpen(false);
      setForm(initialForm);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The draft session could not be created");
    } finally {
      setSubmitting(false);
    }
  };

  const selectTeam = (teamId: string) => {
    const team = teams.find((candidate) => candidate.id === teamId);
    if (team) setForm({ ...form, ourTeamId: team.id, ourTeamName: team.name });
  };

  const selectOpponent = (esportsTeamId: string) => {
    const opponent = opponents.find((candidate) => candidate.id === esportsTeamId);
    setForm({
      ...form,
      opponentEsportsTeamId: opponent?.id ?? "",
      opponentName: opponent?.name ?? "",
    });
  };

  const selectSeries = (seriesId: string) => {
    const selected = series.find((candidate) => candidate.id === seriesId);
    setForm(selected
      ? { ...form, fearlessSeriesId: seriesId, patch: selected.patch, seriesFormat: selected.seriesFormat, gameNumber: 1 }
      : { ...form, fearlessSeriesId: "new" });
  };

  const setMode = (mode: SessionForm["mode"]) => {
    setForm({ ...form, mode, seriesFormat: mode === "fearless" && form.seriesFormat === "BO1" ? "BO3" : form.seriesFormat });
  };

  return (
    <>
      <div className="draft-session-controls">
        <label>
          <span>Draft</span>
          <select value={selectedId ?? ""} onChange={(event) => onSelect(event.target.value)} disabled={!enabled || sessions.length === 0}>
            {!enabled ? <option value="">Preview workspace</option> : null}
            {enabled && sessions.length === 0 ? <option value="">Start your first draft</option> : null}
            {sessions.map((session) => <option value={session.id} key={session.id}>{sessionLabel(session)}</option>)}
          </select>
        </label>
        <button className="primary-button" type="button" disabled={!enabled} onClick={openDialog} title={enabled ? "Start a draft" : "Sign in to start a draft"}>
          <Plus aria-hidden="true" />Start draft
        </button>
      </div>

      {open ? (
        <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
          <section className="session-dialog session-dialog--guided" role="dialog" aria-modal="true" aria-labelledby="new-session-title">
            <header><span><h2 id="new-session-title">Start a draft</h2><small>Your club and current patch are already selected.</small></span><button className="icon-button" type="button" title="Close" onClick={() => setOpen(false)}><X aria-hidden="true" /></button></header>
            <form onSubmit={submit}>
              <label className="form-field form-field--wide"><span>Find opponent</span><input autoFocus type="search" placeholder={`Search ${club.data?.team?.catalogRegion ?? "professional"} teams`} value={opponentQuery} onChange={(event) => setOpponentQuery(event.target.value)} /></label>
              <label className="form-field form-field--wide"><span>Opponent</span><select required value={form.opponentEsportsTeamId} onChange={(event) => selectOpponent(event.target.value)}><option value="">{catalog.isLoading ? "Loading professional teams..." : opponents.length === 0 ? "No team found" : "Select a professional team"}</option>{opponents.map((team) => <option value={team.id} key={team.id}>{team.name}{team.acronym ? ` · ${team.acronym}` : ""}{team.region ? ` · ${team.region}` : ""}</option>)}</select></label>
              {form.opponentEsportsTeamId ? (
                <div className="session-dialog__opponent" aria-live="polite">
                  <div><strong>{opponentContext.data?.team.name ?? form.opponentName}</strong><span>{opponentContext.isLoading ? "Loading roster..." : `${opponentContext.data?.roster.length ?? 0} roster members · ${opponentContext.data?.history.games ?? 0} pro games on patch ${form.patch}`}</span></div>
                  <ol>{(opponentContext.data?.roster ?? []).slice(0, 5).map((player) => <li key={player.id}><span>{player.role ?? "SUB"}</span><strong>{player.handle}</strong></li>)}</ol>
                </div>
              ) : null}
              <label className="form-field"><span>Series format</span><select value={form.seriesFormat} onChange={(event) => setForm({ ...form, seriesFormat: event.target.value as SeriesFormat, gameNumber: 1 })}><option>BO1</option><option>BO3</option><option>BO5</option></select></label>
              <label className="form-field form-field--toggle"><span>Full Fearless</span><input type="checkbox" checked={form.mode === "fearless"} onChange={(event) => setMode(event.target.checked ? "fearless" : "live")} /></label>

              <div className="session-dialog__defaults">
                <span><small>Our team</small><strong>{form.ourTeamName}</strong></span>
                <span><small>Patch</small><strong>{form.patch}</strong></span>
                <span><small>Starting side</small><strong>{form.activeSide === "blue" ? "Blue" : "Red"}</strong></span>
              </div>

              <details className="session-dialog__advanced">
                <summary><Settings2 aria-hidden="true" />Advanced setup</summary>
                <div>
                  <label className="form-field form-field--wide"><span>Session name</span><input maxLength={160} placeholder={`${form.ourTeamName} vs ${form.opponentName || "Opponent"}`} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
                  {teams.length > 0 ? (
                    <label className="form-field"><span>Our team</span><select required value={form.ourTeamId} onChange={(event) => selectTeam(event.target.value)}>{teams.map((team) => <option value={team.id} key={team.id}>{team.name}{team.region ? ` · ${team.region}` : ""}</option>)}</select></label>
                  ) : (
                    <label className="form-field"><span>Our team</span><input required minLength={2} maxLength={120} value={form.ourTeamName} onChange={(event) => setForm({ ...form, ourTeamName: event.target.value })} /></label>
                  )}
                  <label className="form-field"><span>Draft mode</span><select value={form.mode} onChange={(event) => setMode(event.target.value as SessionForm["mode"])}><option value="live">Live</option><option value="scenario">Scenario</option><option value="fearless">Fearless</option></select></label>
                  {form.mode === "fearless" ? (
                    <label className="form-field"><span>Fearless series</span><select value={form.fearlessSeriesId} onChange={(event) => selectSeries(event.target.value)}><option value="new">New Full Fearless series</option>{series.filter((item) => item.status === "active").map((item) => <option value={item.id} key={item.id}>{item.name} · {item.seriesFormat}</option>)}</select></label>
                  ) : null}
                  {form.mode === "fearless" && form.fearlessSeriesId === "new" ? <label className="form-field"><span>Series name</span><input maxLength={160} placeholder={`${form.ourTeamName} vs ${form.opponentName || "Opponent"}`} value={form.seriesName} onChange={(event) => setForm({ ...form, seriesName: event.target.value })} /></label> : null}
                  <label className="form-field"><span>Patch</span>{patches.length > 0 ? (
                    <select required disabled={form.mode === "fearless" && form.fearlessSeriesId !== "new"} value={form.patch} onChange={(event) => setForm({ ...form, patch: event.target.value })}>
                      {patches.map((patch) => <option value={patch.analyticalPatch ?? ""} key={patch.version}>{patch.analyticalPatch} · Data Dragon {patch.version}{patch.hasSnapshot ? " · ready" : ""}</option>)}
                    </select>
                  ) : (
                    <input required disabled value={form.patch} title={patchesLoading ? "Official patch registry is syncing" : "Official patch registry is unavailable"} />
                  )}</label>
                  <label className="form-field"><span>Game</span><select value={form.gameNumber} onChange={(event) => setForm({ ...form, gameNumber: Number(event.target.value) })}>{Array.from({ length: seriesGames(form.seriesFormat) }, (_, index) => <option value={index + 1} key={index + 1}>Game {index + 1}</option>)}</select></label>
                  <fieldset className="form-field form-field--wide"><legend>Our side</legend><label><input type="radio" name="side" checked={form.activeSide === "blue"} onChange={() => setForm({ ...form, activeSide: "blue" })} />Blue</label><label><input type="radio" name="side" checked={form.activeSide === "red"} onChange={() => setForm({ ...form, activeSide: "red" })} />Red</label></fieldset>
                  <fieldset className="form-field form-field--wide"><legend>First pick side</legend><label><input type="radio" name="first-pick-side" checked={form.firstPickSide === "blue"} onChange={() => setForm({ ...form, firstPickSide: "blue" })} />Blue</label><label><input type="radio" name="first-pick-side" checked={form.firstPickSide === "red"} onChange={() => setForm({ ...form, firstPickSide: "red" })} />Red</label></fieldset>
                </div>
              </details>

              {error ? <p className="form-error" role="alert">{error}</p> : null}
              <footer><button className="secondary-button" type="button" onClick={() => setOpen(false)}>Cancel</button><button className="primary-button" type="submit" disabled={submitting}>{submitting ? "Starting..." : "Open draft board"}</button></footer>
            </form>
          </section>
        </div>
      ) : null}
    </>
  );
}

function sessionLabel(session: DraftSessionSummary): string {
  const opponent = session.activeSide === "blue" ? session.redTeam.name : session.blueTeam.name;
  return `${opponent} · ${session.seriesFormat} G${session.gameNumber} · ${session.status.replace("_", " ")}`;
}

function seriesGames(format: SeriesFormat): number {
  return format === "BO1" ? 1 : format === "BO3" ? 3 : 5;
}
