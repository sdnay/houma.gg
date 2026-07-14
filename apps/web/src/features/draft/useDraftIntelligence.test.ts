import { describe, expect, it } from "vitest";

import type { DraftActionBaseline } from "../../api/analytics";
import type { DraftSession } from "../../api/draftSessions";
import type { ChampionReference } from "../../api/reference";
import { deriveDraftIntelligence } from "./useDraftIntelligence";

const champions: ChampionReference[] = [
  champion(1, "Annie"),
  champion(2, "Olaf"),
  champion(3, "Galio"),
  champion(4, "TwistedFate"),
];

const draft = {
  id: "10",
  name: "Test",
  mode: "live",
  patch: "16.13",
  seriesFormat: "BO3",
  gameNumber: 1,
  seriesId: null,
  blueTeam: { id: null, name: "Blue" },
  redTeam: { id: null, name: "Red" },
  activeSide: "red",
  firstPickSide: "blue",
  status: "in_progress",
  revision: 2,
  source: "manual",
  pickOrderAvailable: true,
  createdAt: "2026-07-13T08:00:00.000Z",
  updatedAt: "2026-07-13T08:00:00.000Z",
  actions: [
    { id: "1", sequence: 1, side: "blue", type: "ban", championId: 1, role: null, createdAt: "2026-07-13T08:00:00.000Z" },
  ],
} satisfies DraftSession;

const baseline = {
  run: {
    id: "8",
    algorithmVersion: "manual-draft-action-v1",
    sourceSessionCount: 20,
    sourceActionCount: 400,
    sourceContentSha256: "a".repeat(64),
    status: "completed",
    createdAt: "2026-07-13T09:00:00.000Z",
  },
  patch: "16.13",
  firstPickSide: "blue",
  sequence: 2,
  pickOrderAvailable: true,
  source: "manual_completed_sessions",
  context: {
    side: "red",
    type: "ban",
    observations: 20,
    observedChampions: 2,
    candidateUniverseSize: 4,
    dirichletAlpha: 0.5,
    unseenChampionProbability: 0.02,
  },
  candidates: [
    { championId: 1, observations: 10, probability: 0.42 },
    { championId: 2, observations: 5, probability: 0.22 },
  ],
} satisfies DraftActionBaseline;

describe("draft intelligence derivation", () => {
  it("removes drafted champions and renormalizes the legal distribution", () => {
    const result = deriveDraftIntelligence(
      draft,
      { sequence: 2, side: "red", type: "ban" },
      champions,
      baseline,
    );

    expect(result.status).toBe("available");
    expect(result.predictions[0]).toMatchObject({ champion: "Olaf", actionType: "ban", evidenceCount: 5 });
    expect(result.predictions[0]?.probability).toBeCloseTo(0.22 / 0.26);
    expect(result.predictions.some((candidate) => candidate.champion === "Annie")).toBe(false);
  });

  it("refuses a registry universe mismatch", () => {
    const result = deriveDraftIntelligence(
      draft,
      { sequence: 2, side: "red", type: "ban" },
      champions.slice(0, 3),
      baseline,
    );

    expect(result.status).toBe("error");
    expect(result.message).toContain("different candidate universes");
  });

  it("returns an explicit insufficient state for an empty run", () => {
    const result = deriveDraftIntelligence(
      draft,
      { sequence: 2, side: "red", type: "ban" },
      champions,
      { ...baseline, run: { ...baseline.run, status: "empty" }, context: null, candidates: [] },
    );

    expect(result.status).toBe("insufficient_data");
    expect(result.predictions).toEqual([]);
  });

  it("removes champions consumed by previous Fearless games", () => {
    const result = deriveDraftIntelligence(
      draft,
      { sequence: 2, side: "red", type: "ban" },
      champions,
      baseline,
      [2],
    );

    expect(result.status).toBe("available");
    expect(result.predictions.some((candidate) => candidate.champion === "Olaf")).toBe(false);
    expect(result.candidateCount).toBe(2);
  });

  it("labels open professional draft evidence explicitly", () => {
    const result = deriveDraftIntelligence(
      draft,
      { sequence: 2, side: "red", type: "ban" },
      champions,
      {
        ...baseline,
        source: "open_professional_drafts",
        run: { ...baseline.run, algorithmVersion: "open-professional-draft-action-v1" },
      },
    );

    expect(result.evidence).toContainEqual(["Source", "Public professional drafts"]);
    expect(result.evidence).toContainEqual(["Source drafts", "20"]);
  });
});

function champion(championId: number, name: string): ChampionReference {
  return {
    championId,
    dataDragonId: name,
    name,
    title: "",
    blurb: "",
    tags: [],
    resourceType: "Mana",
    info: {},
    stats: {},
    imageFile: `${name}.png`,
  };
}
