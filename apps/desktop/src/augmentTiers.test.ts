import { describe, expect, it } from "vitest";

import { compareAugmentsByAffinity, groupAugmentsByRarity } from "./augmentTiers";
import type { AramAugment, AugmentAffinity } from "./types";

function affinity(tier: AugmentAffinity["tier"], score: number): AugmentAffinity {
  return { tier, score, confidence: "haute", basis: "affinite-kit-v1", reasons: [`raison ${tier}`] };
}

function augment(id: number, name: string, rarity: AramAugment["rarity"], aff: AugmentAffinity | null): AramAugment {
  return { id, name, apiName: `api_${String(id)}`, rarity, iconDataUrl: null, affinity: aff };
}

describe("augmentTiers", () => {
  it("trie par tier puis par score d'affinite decroissant", () => {
    const list = [
      augment(1, "B faible", "gold", affinity("B", 60)),
      augment(2, "OP fort", "gold", affinity("OP", 95)),
      augment(3, "A moyen", "gold", affinity("A", 80)),
      augment(4, "OP moins fort", "gold", affinity("OP", 90)),
    ];
    const sorted = [...list].sort(compareAugmentsByAffinity).map((entry) => entry.id);
    expect(sorted).toEqual([2, 4, 3, 1]);
  });

  it("regroupe par rarete avec les plus rares en premier", () => {
    const groups = groupAugmentsByRarity([
      augment(1, "Argent", "silver", affinity("A", 70)),
      augment(2, "Prismatique", "prismatic", affinity("S", 85)),
      augment(3, "Or", "gold", affinity("OP", 92)),
    ]);
    expect(groups.map((group) => group.rarity)).toEqual(["prismatic", "gold", "silver"]);
  });

  it("place les augments sans affinite en fin de groupe", () => {
    const groups = groupAugmentsByRarity([
      augment(1, "Sans affinite", "gold", null),
      augment(2, "Avec affinite", "gold", affinity("C", 40)),
    ]);
    expect(groups[0]?.augments.map((entry) => entry.id)).toEqual([2, 1]);
  });
});
