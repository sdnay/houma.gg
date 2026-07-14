import { Check, DatabaseZap, Target } from "lucide-react";

import { formatProbability, type CandidatePrediction, type DraftTurn } from "@lol/domain";

import { ChampionToken } from "./ChampionToken";
import type { DraftIntelligenceStatus } from "./useDraftIntelligence";

interface DraftBranchesProps {
  readonly status: DraftIntelligenceStatus;
  readonly message: string;
  readonly predictions: readonly CandidatePrediction[];
  readonly nextTurn: DraftTurn | null;
  readonly selectedBranchId: string;
  readonly onSelect: (branchId: string) => void;
}

export function DraftBranches({
  status,
  message,
  predictions,
  nextTurn,
  selectedBranchId,
  onSelect,
}: DraftBranchesProps) {
  const side = nextTurn?.side === "blue" ? "Blue" : "Red";
  return (
    <section className="branches" aria-labelledby="branches-title">
      <div className="branches__heading">
        <div>
          <h2 id="branches-title">Top next-action branches for {side} side</h2>
          <p>Research posterior · manual completed sessions</p>
        </div>
        {nextTurn ? <span>Turn {nextTurn.sequence} · {nextTurn.type}</span> : null}
      </div>

      {status === "available" ? (
        <div className="branches__list">
          {predictions.map((prediction, index) => {
            const branchId = `branch:${nextTurn?.sequence ?? 0}:${prediction.champion}`;
            const selected = selectedBranchId === branchId;
            return (
              <article className={selected ? "branch-row branch-row--selected" : "branch-row"} key={branchId}>
                <strong className="branch-row__rank">{index + 1}</strong>
                <ChampionToken champion={prediction.champion} />
                <span className="branch-row__champion">
                  <strong>{prediction.champion}</strong>
                  <small>{prediction.actionType.toUpperCase()}</small>
                </span>
                <span className="branch-row__probability">
                  <strong>{formatProbability(prediction.probability)}</strong>
                  <small>posterior probability</small>
                </span>
                <span className="branch-row__observations">
                  <strong>{prediction.evidenceCount}</strong>
                  <small>observed actions</small>
                </span>
                <button
                  className={selected ? "use-plan use-plan--selected" : "use-plan"}
                  type="button"
                  onClick={() => onSelect(branchId)}
                >
                  {selected ? <Check aria-hidden="true" /> : <Target aria-hidden="true" />}
                  {selected ? "Tracked" : "Track"}
                </button>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="branches__state">
          <DatabaseZap aria-hidden="true" />
          <strong>{status === "loading" ? "Loading next-action baseline" : "No ranked branches available"}</strong>
          <p>{message}</p>
        </div>
      )}

      <p className="riot-disclaimer">
        Houma.gg is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
      </p>
    </section>
  );
}
