import type { GlobalBuild } from "./types";

// Classement descriptif du champion en ARAM a partir du corpus global observe.
// Entrees : championWinRate (taux de victoire du CHAMPION, autorise), sampleGames
// (taille de l'echantillon) et confidence (0..1). Aucun taux d'augment n'est
// implique ici : il s'agit uniquement d'une lecture du corpus Match-V5 ARAM.
// La sortie reste descriptive : jamais "victoire garantie".

export type ChampionTier = "OP" | "S" | "A" | "B" | "C" | "D" | "unranked";

export interface ChampionTierVerdict {
  readonly tier: ChampionTier;
  readonly label: string;
  readonly winRate: number | null;
  readonly sampleGames: number;
  readonly confidence: number;
  readonly ranked: boolean;
  readonly caveat: string;
}

// Echantillon minimum pour oser un classement. En dessous, on reste "non classe"
// pour ne pas presenter un bruit statistique comme un verdict.
export const CHAMPION_TIER_MIN_SAMPLE = 200;

// Seuils ARAM raisonnables sur le taux de victoire du champion. En ARAM le win
// rate est plus resserre qu'en Faille : 54%+ est deja tres au-dessus de la moyenne.
const THRESHOLDS: readonly (readonly [number, ChampionTier])[] = [
  [0.54, "OP"],
  [0.52, "S"],
  [0.505, "A"],
  [0.49, "B"],
  [0.47, "C"],
];

const LABELS: Readonly<Record<ChampionTier, string>> = {
  OP: "Domine la meta ARAM",
  S: "Tres fort en ARAM",
  A: "Au-dessus de la moyenne",
  B: "Equilibre",
  C: "Sous la moyenne",
  D: "En difficulte",
  unranked: "Echantillon insuffisant",
};

export function championTier(global: GlobalBuild | null | undefined): ChampionTierVerdict {
  const winRate = global?.championWinRate ?? null;
  const sampleGames = global?.sampleGames ?? 0;
  const confidence = global?.confidence ?? 0;
  const ranked = winRate !== null && sampleGames >= CHAMPION_TIER_MIN_SAMPLE;
  if (!ranked) {
    return {
      tier: "unranked",
      label: LABELS.unranked,
      winRate,
      sampleGames,
      confidence,
      ranked: false,
      caveat: "Trop peu de parties observees pour classer ce champion.",
    };
  }
  let tier: ChampionTier = "D";
  for (const [threshold, candidate] of THRESHOLDS) {
    if (winRate >= threshold) {
      tier = candidate;
      break;
    }
  }
  return {
    tier,
    label: LABELS[tier],
    winRate,
    sampleGames,
    confidence,
    ranked: true,
    caveat: "Lecture descriptive du corpus ARAM, pas une garantie de resultat.",
  };
}
