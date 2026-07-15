import type { LiveAramSnapshot } from "./types";

export function liveStrategySignature(snapshot: LiveAramSnapshot) {
  return JSON.stringify([
    snapshot.championName,
    snapshot.level,
    Math.floor(snapshot.gameTimeSeconds / 60),
    Math.floor(snapshot.currentGold / 500),
    Math.floor(snapshot.healthPercent * 10),
    snapshot.kills,
    snapshot.deaths,
    snapshot.assists,
    snapshot.abilities.map((ability) => [ability.slot, ability.rank]),
    snapshot.participants.map((participant) => [
      participant.championName,
      participant.isAlly,
      participant.level,
      participant.kills,
      participant.deaths,
      participant.assists,
      [...participant.itemIds].sort((left, right) => left - right),
    ]),
    snapshot.items.map((item) => item.id).sort((left, right) => left - right),
  ]);
}
