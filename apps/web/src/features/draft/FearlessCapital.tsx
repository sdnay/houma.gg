import { DatabaseZap, ShieldCheck, Trophy } from "lucide-react";
import { useState } from "react";

import type { FearlessCapital as FearlessCapitalData } from "../../api/draftSeries";
import { officialChampionPortraitPath, type ChampionReference } from "../../api/reference";

interface FearlessCapitalProps {
  readonly data: FearlessCapitalData | undefined;
  readonly champions: readonly ChampionReference[];
  readonly loading: boolean;
  readonly error: unknown;
  readonly currentGame: { readonly id: string; readonly gameNumber: number; readonly status: string };
  readonly onRecordResult: (winnerTeam: "team_a" | "team_b") => Promise<void>;
}

export function FearlessCapital({ data, champions, loading, error, currentGame, onRecordResult }: FearlessCapitalProps) {
  const [savingWinner, setSavingWinner] = useState<"team_a" | "team_b" | null>(null);
  const [resultError, setResultError] = useState<string | null>(null);
  const championsById = new Map(champions.map((champion) => [champion.championId, champion]));
  const currentResult = data?.results.find((result) => result.gameNumber === currentGame.gameNumber);
  const record = async (winnerTeam: "team_a" | "team_b") => {
    setSavingWinner(winnerTeam);
    setResultError(null);
    try {
      await onRecordResult(winnerTeam);
    } catch {
      setResultError("The game result could not be recorded.");
    } finally {
      setSavingWinner(null);
    }
  };
  return (
    <section className="fearless-capital" aria-labelledby="fearless-capital-title">
      <div className="fearless-capital__summary">
        <ShieldCheck aria-hidden="true" />
        <span>
          <strong id="fearless-capital-title">Full Fearless capital</strong>
          <small>{data?.series.name ?? "Loading series"} · global for both teams</small>
        </span>
        <span className="fearless-capital__metric"><strong>{data?.consumedChampionCount ?? 0}</strong><small>consumed</small></span>
        <span className="fearless-capital__metric"><strong>{data?.remainingChampionCount ?? "—"}</strong><small>remaining</small></span>
        {data ? <span className="fearless-capital__metric fearless-capital__score"><strong>{data.score.teamA}:{data.score.teamB}</strong><small>series score</small></span> : null}
      </div>
      {loading ? <p className="fearless-capital__state">Loading champion capital...</p> : null}
      {error ? <p className="fearless-capital__state" role="alert"><DatabaseZap aria-hidden="true" /> Champion capital unavailable</p> : null}
      {data && data.consumedChampions.length === 0 ? <p className="fearless-capital__state">Game 1 · no previous picks consumed</p> : null}
      {data && data.consumedChampions.length > 0 ? (
        <div className="fearless-capital__champions" aria-label="Consumed champions">
          {data.consumedChampions.map((entry) => {
            const champion = championsById.get(entry.championId);
            return (
              <span className="fearless-capital__champion" key={entry.championId} title={`${champion?.name ?? entry.championId} · Game ${entry.firstGame}`}>
                <span>{champion?.name.slice(0, 2).toUpperCase() ?? entry.championId}</span>
                {champion ? <img alt="" src={officialChampionPortraitPath(champion)} width="34" height="34" /> : null}
              </span>
            );
          })}
        </div>
      ) : null}
      {data && currentGame.status === "completed" && !currentResult ? (
        <div className="fearless-result">
          <span><Trophy aria-hidden="true" /><strong>Game {currentGame.gameNumber} winner</strong></span>
          <button type="button" disabled={savingWinner !== null} onClick={() => void record("team_a")}>{savingWinner === "team_a" ? "Saving..." : data.series.teamA.name}</button>
          <button type="button" disabled={savingWinner !== null} onClick={() => void record("team_b")}>{savingWinner === "team_b" ? "Saving..." : data.series.teamB.name}</button>
          {resultError ? <small role="alert">{resultError}</small> : null}
        </div>
      ) : null}
      {currentResult ? <p className="fearless-capital__state">Game {currentGame.gameNumber} winner · {currentResult.winnerTeam === "team_a" ? data?.series.teamA.name : data?.series.teamB.name}</p> : null}
    </section>
  );
}
