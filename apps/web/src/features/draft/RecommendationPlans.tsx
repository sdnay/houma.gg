import { Check, ChevronRight, MoreVertical } from "lucide-react";

import { confidenceLabel, formatProbability, type DraftPlan } from "@lol/domain";

import { ChampionToken } from "./ChampionToken";

interface RecommendationPlansProps {
  readonly plans: readonly DraftPlan[];
  readonly selectedPlanId: string;
  readonly onSelect: (planId: string) => void;
}

export function RecommendationPlans({ plans, selectedPlanId, onSelect }: RecommendationPlansProps) {
  return (
    <section className="plans" aria-labelledby="plans-title">
      <div className="plans__heading">
        <h2 id="plans-title">Recommended draft plans for Red side</h2>
        <span>Top 3 of 12 plans</span>
      </div>
      <div className="plans__labels" aria-hidden="true">
        <span>Plan</span><span>Win prob.</span><span>Confidence</span><span>Win condition</span><span>Key risk</span><span>Action</span>
      </div>
      <div className="plans__list">
        {plans.map((plan) => {
          const selected = selectedPlanId === plan.id;
          return (
            <article className={selected ? "plan-row plan-row--selected" : "plan-row"} key={plan.id}>
              <div className="plan-row__plan">
                <strong className="plan-row__rank">{plan.rank}</strong>
                <div className="plan-row__picks">
                  {plan.picks.map((pick, index) => (
                    <span className="mini-pick" key={`${pick.champion}-${pick.role}`}>
                      <ChampionToken champion={pick.champion} />
                      <span><strong>{pick.champion}</strong><small>{pick.role}</small></span>
                      {index < plan.picks.length - 1 ? <ChevronRight className="mini-pick__arrow" aria-hidden="true" /> : null}
                    </span>
                  ))}
                </div>
              </div>
              <strong className="metric metric--positive">{formatProbability(plan.winProbability)}</strong>
              <span className={`metric metric--confidence-${confidenceLabel(plan.confidence).toLowerCase()}`}>
                {confidenceLabel(plan.confidence)}<strong>{formatProbability(plan.confidence)}</strong>
              </span>
              <p>{plan.winCondition}</p>
              <p>{plan.risk}</p>
              <div className="plan-row__actions">
                <button
                  className={selected ? "use-plan use-plan--selected" : "use-plan"}
                  type="button"
                  onClick={() => onSelect(plan.id)}
                >
                  {selected ? <Check aria-hidden="true" /> : null}
                  {selected ? "Selected" : "Use plan"}
                </button>
                <button className="icon-button" type="button" title={`More actions for plan ${plan.rank}`}>
                  <MoreVertical aria-hidden="true" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
      <button className="plans__all" type="button">View all plans <ChevronRight aria-hidden="true" /></button>
      <p className="riot-disclaimer">
        Houma.gg is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
      </p>
    </section>
  );
}
