import { CheckCircle2, DatabaseZap, Info, LoaderCircle, MessageSquareText, TriangleAlert } from "lucide-react";

import { formatProbability, type CandidatePrediction, type DraftTurn, type ModelFactor } from "@lol/domain";

import { ChampionToken } from "./ChampionToken";
import type { DraftIntelligenceStatus } from "./useDraftIntelligence";

type InspectorTab = "intelligence" | "chat";

interface IntelligencePanelProps {
  readonly tab: InspectorTab;
  readonly onTabChange: (tab: InspectorTab) => void;
  readonly predictions: readonly CandidatePrediction[];
  readonly factors: readonly ModelFactor[];
  readonly evidence: readonly (readonly [string, string])[];
  readonly simulationRevision: number;
  readonly status: DraftIntelligenceStatus | "demo";
  readonly message: string;
  readonly nextTurn: DraftTurn | null;
  readonly candidateCount: number;
}

export function IntelligencePanel({
  tab,
  onTabChange,
  predictions,
  factors,
  evidence,
  simulationRevision,
  status,
  message,
  nextTurn,
  candidateCount,
}: IntelligencePanelProps) {
  return (
    <aside className="intelligence-panel" aria-label="Draft intelligence">
      <div className="inspector-tabs" role="tablist" aria-label="Inspector view">
        <button
          className={tab === "intelligence" ? "inspector-tab inspector-tab--active" : "inspector-tab"}
          type="button"
          role="tab"
          aria-selected={tab === "intelligence"}
          onClick={() => onTabChange("intelligence")}
        >Intelligence</button>
        <button
          className={tab === "chat" ? "inspector-tab inspector-tab--active" : "inspector-tab"}
          type="button"
          role="tab"
          aria-selected={tab === "chat"}
          onClick={() => onTabChange("chat")}
        >Chat</button>
      </div>

      {tab === "intelligence" ? (
        <div className="inspector-content">
          <section className="inspector-section">
            <h2>Next action prediction <Info aria-label={status === "demo" ? "Demonstration values only" : "Research posterior from versioned draft evidence; production calibration remains gated"} /></h2>
            {status === "demo" ? <p>Demonstration picks for <strong>Red side</strong></p> : null}
            {status !== "demo" && nextTurn ? (
              <p>Most likely {nextTurn.type}s for <strong>{nextTurn.side} side</strong> (turn {nextTurn.sequence})</p>
            ) : null}
            {predictions.length > 0 ? (
              <>
                <div className="prediction-list" key={simulationRevision}>
                  {predictions.map((prediction, index) => (
                    <div className="prediction-row" key={prediction.champion}>
                      <strong className="prediction-row__rank">{index + 1}</strong>
                      <ChampionToken champion={prediction.champion} />
                      <span className="prediction-row__name"><strong>{prediction.champion}</strong><small>{prediction.actionType.toUpperCase()}</small></span>
                      <span className="prediction-row__probability">
                        <strong>{formatProbability(prediction.probability)}</strong>
                        <i><span style={{ width: `${prediction.probability * 100}%` }} /></i>
                      </span>
                    </div>
                  ))}
                </div>
                <span className="section-meta">{candidateCount || 23} legal candidates evaluated</span>
              </>
            ) : <PredictionState status={status} message={message} />}
          </section>

          {factors.length > 0 ? <section className="inspector-section">
            <h2>Model factors <Info aria-label="Factors used by the active model" /></h2>
            <dl className="factor-list">
              {factors.map((factor) => (
                <div key={factor.label}>
                  <dt>{factor.label}</dt>
                  <dd className={`tone-${factor.tone}`}>{factor.value}</dd>
                </div>
              ))}
            </dl>
          </section> : null}

          {evidence.length > 0 ? <section className="inspector-section">
            <h2>Evidence <Info aria-label="Source-backed model evidence" /></h2>
            <dl className="evidence-list">
              {evidence.map(([label, value]) => (
                <div key={label}><dt><span className="evidence-icon" />{label}</dt><dd>{value}</dd></div>
              ))}
            </dl>
          </section> : null}
        </div>
      ) : (
        <div className="chat-panel" role="tabpanel">
          <span className="chat-panel__icon"><MessageSquareText aria-hidden="true" /></span>
          <h2>{status === "demo" ? "Draft analyst demo" : "Draft analyst not connected"}</h2>
          <p>{status === "demo" ? "The demonstration workspace shows the future analyst surface." : "The generative agent will be connected only after it can cite versioned model evidence."}</p>
        </div>
      )}
    </aside>
  );
}

function PredictionState({ status, message }: { readonly status: DraftIntelligenceStatus | "demo"; readonly message: string }) {
  const Icon = status === "loading" ? LoaderCircle : status === "complete" ? CheckCircle2 : status === "error" ? TriangleAlert : DatabaseZap;
  return (
    <div className={`prediction-state prediction-state--${status}`}>
      <Icon aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export type { InspectorTab };
