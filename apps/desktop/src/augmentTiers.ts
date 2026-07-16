import type { AramAugment } from "./types";

// Regroupement et tri des augments pour l'affichage en tier list facon Blitz.
// Le tri repose UNIQUEMENT sur l'affinite mecanique de kit (.affinity), jamais
// sur un taux de victoire. Le tier OP/S/A/B/C/D est une affinite explicable.

export type AugmentTier = "OP" | "S" | "A" | "B" | "C" | "D" | "N/E";

const TIER_RANK: Readonly<Record<AugmentTier, number>> = {
  OP: 0,
  S: 1,
  A: 2,
  B: 3,
  C: 4,
  D: 5,
  "N/E": 6,
};

// Ordre d'affichage des raretes : le plus rare en premier, comme dans le jeu.
export const AUGMENT_RARITY_ORDER: readonly AramAugment["rarity"][] = ["prismatic", "gold", "silver", "unknown"];

const RARITY_RANK: Readonly<Record<AramAugment["rarity"], number>> = {
  prismatic: 0,
  gold: 1,
  silver: 2,
  unknown: 3,
};

export interface AugmentRarityGroup {
  readonly rarity: AramAugment["rarity"];
  readonly augments: readonly AramAugment[];
}

export function augmentTier(augment: AramAugment): AugmentTier {
  return augment.affinity?.tier ?? "N/E";
}

// Score d'affinite (0..100) utilise comme cle de tri fine dans un meme tier.
function affinityScore(augment: AramAugment): number {
  return augment.affinity?.score ?? -1;
}

export function compareAugmentsByAffinity(left: AramAugment, right: AramAugment): number {
  const rank = TIER_RANK[augmentTier(left)] - TIER_RANK[augmentTier(right)];
  if (rank !== 0) return rank;
  const score = affinityScore(right) - affinityScore(left);
  if (score !== 0) return score;
  return left.name.localeCompare(right.name);
}

// Groupe les augments par rarete (rares d'abord) et trie chaque groupe par
// affinite decroissante. Les groupes vides sont omis.
export function groupAugmentsByRarity(augments: readonly AramAugment[]): readonly AugmentRarityGroup[] {
  const buckets = new Map<AramAugment["rarity"], AramAugment[]>();
  for (const augment of augments) {
    const bucket = buckets.get(augment.rarity);
    if (bucket) bucket.push(augment);
    else buckets.set(augment.rarity, [augment]);
  }
  return [...buckets.entries()]
    .sort(([left], [right]) => RARITY_RANK[left] - RARITY_RANK[right])
    .map(([rarity, list]) => ({ rarity, augments: [...list].sort(compareAugmentsByAffinity) }));
}

// Meilleure mecanique lisible pour une carte : premiere raison d'affinite,
// sinon un repli descriptif.
export function augmentMechanic(augment: AramAugment): string {
  const reason = augment.affinity?.reasons[0];
  if (reason && reason.trim().length > 0) return reason;
  return "Affinite de kit a recalculer en partie.";
}
