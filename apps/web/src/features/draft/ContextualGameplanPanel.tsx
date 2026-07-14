import { DatabaseZap, PackageSearch } from "lucide-react";

import { formatProbability } from "@lol/domain";

import { GameplanApiError, type ContextualGameplan } from "../../api/analytics";
import type { ChampionReference, ItemReference } from "../../api/reference";
import { itemPortraitAssetPath } from "../../config/dataDragon";
import { ChampionToken } from "./ChampionToken";

interface ContextualGameplanPanelProps {
  readonly data: ContextualGameplan | undefined;
  readonly error: unknown;
  readonly loading: boolean;
  readonly champions: readonly ChampionReference[];
  readonly items: readonly ItemReference[];
}

export function ContextualGameplanPanel({ data, error, loading, champions, items }: ContextualGameplanPanelProps) {
  const championsById = new Map(champions.map((champion) => [champion.championId, champion]));
  const itemsById = new Map(items.map((item) => [item.itemId, item]));
  if (loading) return <GameplanState message="Loading contextual final-item sets..." />;
  if (error) {
    const message = error instanceof GameplanApiError && error.code === "GAMEPLAN_BASELINE_UNAVAILABLE"
      ? "No completed item baseline exists for this patch yet."
      : "Contextual item gameplans are unavailable.";
    return <GameplanState message={message} error />;
  }
  if (!data) return null;
  return (
    <section className="contextual-gameplan" aria-labelledby="contextual-gameplan-title">
      <div className="contextual-gameplan__heading">
        <span><PackageSearch aria-hidden="true" /><span><strong id="contextual-gameplan-title">Contextual item gameplan</strong><small>Final inventory sets · purchase order unavailable</small></span></span>
        <code>{data.provenance.algorithmVersion} · {data.provenance.sourceContentSha256.slice(0, 12)}</code>
      </div>
      <div className="contextual-gameplan__champions">
        {data.champions.map((entry) => {
          const champion = championsById.get(entry.championId);
          return (
            <div className="champion-gameplan" key={entry.championId}>
              <div className="champion-gameplan__identity"><ChampionToken champion={champion?.name} /><span><strong>{champion?.name ?? entry.championId}</strong><small>{entry.role}</small></span></div>
              {entry.recommendations.length ? entry.recommendations.map((recommendation) => (
                <article className="item-set" key={recommendation.rank}>
                  <strong className="item-set__rank">{recommendation.rank}</strong>
                  <div className="item-set__items">
                    {recommendation.itemIds.map((itemId) => {
                      const item = itemsById.get(itemId);
                      return <span key={itemId} title={item?.name ?? `Item ${itemId}`}><span>{itemId}</span><img src={itemPortraitAssetPath(itemId)} alt={item?.name ?? `Item ${itemId}`} width="30" height="30" /></span>;
                    })}
                  </div>
                  <span><small>Context</small><strong>{recommendation.contextMatches}/9</strong></span>
                  <span><small>Win posterior</small><strong>{formatProbability(recommendation.posteriorWinRate)}</strong></span>
                  <span><small>Wilson</small><strong>{formatProbability(recommendation.winRateInterval.lower)}–{formatProbability(recommendation.winRateInterval.upper)}</strong></span>
                  <span><small>Sample</small><strong>{recommendation.sample.games} games</strong></span>
                </article>
              )) : <p>No item set reaches the minimum sample in a comparable context.</p>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function GameplanState({ message, error = false }: { readonly message: string; readonly error?: boolean }) {
  return <section className="contextual-gameplan contextual-gameplan--state" role={error ? "alert" : "status"}><DatabaseZap aria-hidden="true" /><span><strong>Contextual item gameplan</strong><small>{message}</small></span></section>;
}
