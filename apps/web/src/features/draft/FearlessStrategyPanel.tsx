import { BrainCircuit, Play, ShieldAlert } from "lucide-react";
import { useState } from "react";

import { formatProbability } from "@lol/domain";

import {
  DraftSeriesApiError,
  fetchFearlessSeriesStrategy,
  type FearlessCapital,
  type FearlessFutureGame,
  type FearlessSeriesStrategy,
} from "../../api/draftSeries";
import type { DraftSession } from "../../api/draftSessions";
import type { ChampionReference, ReferenceSession } from "../../api/reference";
import { ChampionToken } from "./ChampionToken";

interface FearlessStrategyPanelProps {
  readonly draft: DraftSession;
  readonly capital: FearlessCapital;
  readonly session: ReferenceSession;
  readonly champions: readonly ChampionReference[];
}

export function FearlessStrategyPanel({ draft, capital, session, champions }: FearlessStrategyPanelProps) {
  const [games, setGames] = useState<readonly FearlessFutureGame[]>(() => defaultFutureGames(draft, capital));
  const [strategy, setStrategy] = useState<FearlessSeriesStrategy | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const championsById = new Map(champions.map((champion) => [champion.championId, champion]));

  const updateGame = (gameNumber: number, field: "teamASide" | "firstPickSide", value: "blue" | "red") => {
    setGames((current) => current.map((game) => game.gameNumber === gameNumber ? { ...game, [field]: value } : game));
    setStrategy(null);
  };
  const optimize = async () => {
    setLoading(true);
    setError(null);
    try {
      setStrategy(await fetchFearlessSeriesStrategy(
        session.organizationId,
        capital.series.id,
        games,
        { accessToken: session.accessToken },
      ));
    } catch (caught) {
      setError(caught);
      setStrategy(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="fearless-strategy" aria-labelledby="fearless-strategy-title">
      <div className="fearless-strategy__heading">
        <span><BrainCircuit aria-hidden="true" /><span><strong id="fearless-strategy-title">BO series strategy</strong><small>Full Fearless champion-capital optimization</small></span></span>
        <button type="button" onClick={() => void optimize()} disabled={loading || draft.actions.length > 0}>
          <Play aria-hidden="true" />{loading ? "Optimizing..." : "Optimize series"}
        </button>
      </div>
      {draft.actions.length > 0 ? <p className="fearless-strategy__notice"><ShieldAlert aria-hidden="true" /> This Game has started. Use the current-draft Top 3 below.</p> : (
        <div className="fearless-strategy__games">
          {games.map((game) => (
            <div className="fearless-game-config" key={game.gameNumber}>
              <strong>Game {game.gameNumber}</strong>
              <label><span>Team A side</span><select value={game.teamASide} onChange={(event) => updateGame(game.gameNumber, "teamASide", event.target.value as "blue" | "red")}><option value="blue">Blue</option><option value="red">Red</option></select></label>
              <label><span>First Selection</span><select value={game.firstPickSide} onChange={(event) => updateGame(game.gameNumber, "firstPickSide", event.target.value as "blue" | "red")}><option value="blue">Blue</option><option value="red">Red</option></select></label>
            </div>
          ))}
        </div>
      )}
      {error ? <StrategyError error={error} /> : null}
      {strategy ? (
        <div className="fearless-strategy__plans">
          <div className="fearless-strategy__summary">
            <strong>Top {strategy.optimization.plans.length}</strong>
            <span>{strategy.optimization.evaluatedStates} policy states evaluated</span>
            <code>{strategy.provenance.outcomeArtifactSha256.slice(0, 12)}</code>
          </div>
          {strategy.optimization.plans.map((plan) => (
            <article className="fearless-series-plan" key={plan.planId}>
              <strong className="fearless-series-plan__rank">{plan.rank}</strong>
              <div className="fearless-series-plan__champions">
                {plan.gamePlan.actions.filter((action) => action.type === "pick").map((action) => {
                  const champion = championsById.get(action.championId);
                  return <span key={`${action.championId}-${action.role}`} title={`${champion?.name ?? action.championId} · ${action.role}`}><ChampionToken champion={champion?.name} /></span>;
                })}
              </div>
              <span><small>Game win</small><strong>{formatProbability(plan.gameWinProbability)}</strong></span>
              <span><small>Series win</small><strong>{formatProbability(plan.seriesWinProbability)}</strong></span>
              <span><small>After win</small><strong>{continuationLabel(plan.continuationAfterWin)}</strong></span>
              <span><small>After loss</small><strong>{continuationLabel(plan.continuationAfterLoss)}</strong></span>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function defaultFutureGames(draft: DraftSession, capital: FearlessCapital): FearlessFutureGame[] {
  const maxGames = capital.series.seriesFormat === "BO3" ? 3 : 5;
  const teamAIsBlue = capital.series.teamA.id
    ? capital.series.teamA.id === draft.blueTeam.id
    : capital.series.teamA.name.localeCompare(draft.blueTeam.name, "en", { sensitivity: "base" }) === 0;
  const currentTeamASide = teamAIsBlue ? "blue" : "red";
  return Array.from({ length: maxGames - draft.gameNumber + 1 }, (_, index) => ({
    gameNumber: draft.gameNumber + index,
    teamASide: index % 2 === 0 ? currentTeamASide : opposite(currentTeamASide),
    firstPickSide: index % 2 === 0 ? draft.firstPickSide : opposite(draft.firstPickSide),
  }));
}

function opposite(side: "blue" | "red"): "blue" | "red" {
  return side === "blue" ? "red" : "blue";
}

function continuationLabel(planId: string | null): string {
  if (!planId) return "Series ends";
  return planId.replace(/^g/, "G").replace(/-blue-|-red-/g, " · ");
}

function StrategyError({ error }: { readonly error: unknown }) {
  const message = error instanceof DraftSeriesApiError && error.code === "DRAFT_SEARCH_MODEL_NOT_PROMOTED"
    ? "Outcome model not promoted. Temporal Brier and log-loss gates must pass first."
    : error instanceof DraftSeriesApiError && error.code.includes("BASELINE")
      ? "A First Selection-aware action or role baseline is not promoted for this patch."
      : error instanceof Error ? error.message : "Series optimization failed.";
  return <p className="fearless-strategy__notice" role="alert"><ShieldAlert aria-hidden="true" />{message}</p>;
}
