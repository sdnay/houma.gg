import type {
  CandidatePrediction,
  DraftContext,
  DraftPlan,
  DraftSlot,
  ModelFactor,
} from "@lol/domain";

export const draftContext: DraftContext = {
  organization: "Karmine Corp",
  opponent: "G2 Esports",
  patch: "16.13",
  format: "BO3",
  gameNumber: 1,
  activeSide: "red",
};

export const blueSlots: readonly DraftSlot[] = [
  { index: 1, champion: "Aurora", role: "MID", status: "locked" },
  { index: 2, champion: "Vi", role: "JGL", status: "locked" },
  { index: 3, role: "TOP", status: "pending" },
  { index: 4, role: "BOT", status: "pending" },
  { index: 5, role: "SUP", status: "pending" },
];

export const redSlots: readonly DraftSlot[] = [
  { index: 1, champion: "Rumble", role: "TOP", status: "locked" },
  { index: 2, champion: "Wukong", role: "JGL", status: "locked" },
  { index: 3, role: "MID", status: "active" },
  { index: 4, role: "BOT", status: "pending" },
  { index: 5, role: "SUP", status: "pending" },
];

export const blueBans = ["Ahri", "Jinx", "Nautilus", "Orianna", "Kai'Sa"] as const;
export const redBans = ["Aurora", "Ahri", "Jinx", "Rell", "Nautilus"] as const;

export const predictions: readonly CandidatePrediction[] = [
  { champion: "Orianna", actionType: "pick", probability: 0.46, evidenceCount: 12 },
  { champion: "Ahri", actionType: "pick", probability: 0.27, evidenceCount: 9 },
  { champion: "Aurora", actionType: "pick", probability: 0.14, evidenceCount: 7 },
];

export const modelFactors: readonly ModelFactor[] = [
  { label: "Model confidence", value: "High 72%", tone: "positive" },
  { label: "Meta fit (16.13)", value: "Good 68%", tone: "positive" },
  { label: "Draft similarity", value: "Medium 51%", tone: "warning" },
  { label: "Side win rate delta", value: "Red +1.8%", tone: "negative" },
];

export const evidence = [
  ["KCorp first 2 picks win rate", "68%"],
  ["G2 Rumble win rate", "61%"],
  ["Orianna vs KCorp", "+3.2%"],
  ["Ahri priority this patch", "High"],
  ["KCorp mid pool is thin", "Medium"],
] as const;

export const draftPlans: readonly DraftPlan[] = [
  {
    id: "control-front-to-back",
    rank: 1,
    picks: [
      { champion: "Orianna", role: "MID" },
      { champion: "Kai'Sa", role: "BOT" },
      { champion: "Rell", role: "SUP" },
    ],
    winProbability: 0.562,
    confidence: 0.72,
    winCondition: "Scale to two items and force mid-jungle teamfights.",
    risk: "Early pressure from KCorp top/jungle.",
  },
  {
    id: "snowball-pick",
    rank: 2,
    picks: [
      { champion: "Ahri", role: "MID" },
      { champion: "Jinx", role: "BOT" },
      { champion: "Nautilus", role: "SUP" },
    ],
    winProbability: 0.521,
    confidence: 0.58,
    winCondition: "Snowball lanes and accelerate neutral objectives.",
    risk: "Reliant on an early gold lead.",
  },
  {
    id: "comfort-scale",
    rank: 3,
    picks: [
      { champion: "Aurora", role: "MID" },
      { champion: "Kai'Sa", role: "BOT" },
      { champion: "Rell", role: "SUP" },
    ],
    winProbability: 0.493,
    confidence: 0.52,
    winCondition: "Pick into comfort and outscale through side control.",
    risk: "Less bot-lane pressure.",
  },
];
