import { Check, ChevronRight, LockKeyhole } from "lucide-react";
import { useMemo } from "react";

import { confidenceLabel, formatProbability } from "@lol/domain";

import { DraftPlanApiError, type DraftPlanSearch } from "../../api/analytics";
import type { ChampionReference } from "../../api/reference";
import { ChampionToken } from "./ChampionToken";

interface ConnectedDraftPlansProps {
  readonly data: DraftPlanSearch | undefined;
  readonly error: unknown;
  readonly loading: boolean;
  readonly champions: readonly ChampionReference[];
  readonly selectedPlanId: string;
  readonly onSelect: (planId: string) => void;
}

export function ConnectedDraftPlans({
  data,
  error,
  loading,
  champions,
  selectedPlanId,
  onSelect,
}: ConnectedDraftPlansProps) {
  const championsById = useMemo(
    () => new Map(champions.map((champion) => [champion.championId, champion])),
    [champions],
  );
  if (loading) return <PlanState title="Searching complete drafts" detail="Loading promoted models and legal candidate distributions." />;
  if (error) return <PlanErrorState error={error} />;
  if (!data?.search.plans.length) return <PlanState title="No legal plan retained" detail="The search completed without a plan satisfying the current constraints." />;

  return (
    <section className="plans plans--connected" aria-labelledby="plans-title">
      <div className="plans__heading">
        <h2 id="plans-title">Recommended draft plans for {data.activeSide} side</h2>
        <span>Top {data.search.plans.length} · {data.search.evaluatedLeaves} complete leaves</span>
      </div>
      <div className="plans__labels plans__labels--search" aria-hidden="true">
        <span>Plan</span><span>Win prob.</span><span>Worst case</span><span>Confidence</span><span>Coverage</span><span>Action</span>
      </div>
      <div className="plans__list">
        {data.search.plans.map((plan) => {
          const planId = `${data.draftSessionId}:${plan.rank}`;
          const selected = selectedPlanId === planId;
          return (
            <article className={selected ? "plan-row plan-row--search plan-row--selected" : "plan-row plan-row--search"} key={planId}>
              <div className="plan-row__plan">
                <strong className="plan-row__rank">{plan.rank}</strong>
                <div className="plan-row__picks">
                  {plan.actions.map((action, index) => {
                    const champion = championsById.get(action.championId);
                    return (
                      <span className="mini-pick" key={`${action.sequence}-${action.championId}`}>
                        <ChampionToken champion={champion?.name} />
                        <span>
                          <strong>{champion?.name ?? `Champion ${action.championId}`}</strong>
                          <small>{action.type === "ban" ? "BAN" : action.role}</small>
                        </span>
                        {index < plan.actions.length - 1 ? <ChevronRight className="mini-pick__arrow" aria-hidden="true" /> : null}
                      </span>
                    );
                  })}
                </div>
              </div>
              <strong className="metric metric--positive">{formatProbability(plan.winProbability)}</strong>
              <strong className="metric metric--risk">{formatProbability(plan.worstCaseWinProbability)}</strong>
              <span className={`metric metric--confidence-${confidenceLabel(plan.confidence).toLowerCase()}`}>
                {confidenceLabel(plan.confidence)}<strong>{formatProbability(plan.confidence)}</strong>
              </span>
              <span className="plan-coverage">
                <strong>{formatProbability(plan.scenarioMass)}</strong>
                <small>{plan.evaluatedScenarios} scenarios</small>
              </span>
              <div className="plan-row__actions">
                <button
                  className={selected ? "use-plan use-plan--selected" : "use-plan"}
                  type="button"
                  onClick={() => onSelect(planId)}
                >
                  {selected ? <Check aria-hidden="true" /> : null}
                  {selected ? "Selected" : "Use plan"}
                </button>
              </div>
            </article>
          );
        })}
      </div>
      <dl className="plan-provenance">
        <div><dt>Search</dt><dd>{data.search.algorithmVersion}</dd></div>
        <div><dt>Outcome</dt><dd>{data.provenance.outcomeModel.artifactSha256.slice(0, 12)}</dd></div>
        <div><dt>Actions</dt><dd>{data.provenance.actionBaseline.sourceContentSha256.slice(0, 12)}</dd></div>
        <div><dt>Roles</dt><dd>{data.provenance.championRoleBaseline.sourceContentSha256.slice(0, 12)}</dd></div>
      </dl>
    </section>
  );
}

function PlanErrorState({ error }: { readonly error: unknown }) {
  if (error instanceof DraftPlanApiError) {
    const gate = gateCopy(error);
    return <PlanState title={gate.title} detail={gate.detail} code={error.code} />;
  }
  return <PlanState title="Draft search unavailable" detail="The connected search endpoint could not be loaded." />;
}

function PlanState({ title, detail, code }: { readonly title: string; readonly detail: string; readonly code?: string }) {
  return (
    <section className="plans plan-state" aria-live="polite">
      <LockKeyhole aria-hidden="true" />
      <div><h2>{title}</h2><p>{detail}</p>{code ? <small>{code}</small> : null}</div>
    </section>
  );
}

function gateCopy(error: DraftPlanApiError): { readonly title: string; readonly detail: string } {
  if (error.code === "DRAFT_SEARCH_MODEL_NOT_PROMOTED") {
    return { title: "Outcome model not promoted", detail: "Temporal evaluation has not passed the Brier and log-loss gates on authorized data." };
  }
  if (error.code === "ROLE_ASSIGNMENT_REQUIRED") {
    return { title: "Role assignments required", detail: "Assign an explicit role to every recorded pick before scoring complete compositions." };
  }
  if (error.code.includes("BASELINE") || error.code.includes("CONTEXT")) {
    return { title: "Search evidence incomplete", detail: "A versioned action or champion-role baseline is missing for this patch and turn." };
  }
  return { title: "Draft search gated", detail: error.message };
}
