import { describe, expect, it, vi } from "vitest";

import { fetchOfficialChampionCatalog, fetchPatchRegistry, fetchPlatformChampionCatalog } from "./reference";

const champion = {
  championId: 266,
  dataDragonId: "Aatrox",
  name: "Aatrox",
  title: "the Darkin Blade",
  blurb: "Test blurb",
  tags: ["Fighter"],
  resourceType: "Blood Well",
  info: { attack: 8 },
  stats: { hp: 650 },
  imageFile: "Aatrox.png",
};

describe("reference API client", () => {
  it("paginates the authenticated platform catalog", async () => {
    const fetchImplementation = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        patch: { version: "16.13.1", locale: "en_US", manifestSha256: "a".repeat(64) },
        items: [{ ...champion, name: "Zed", dataDragonId: "Zed", championId: 238 }],
        nextCursor: "238",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        patch: { version: "16.13.1", locale: "en_US", manifestSha256: "a".repeat(64) },
        items: [champion],
        nextCursor: null,
      }), { status: 200 }));

    const catalog = await fetchPlatformChampionCatalog({
      session: { organizationId: "3", accessToken: "verified-token" },
      baseUrl: "http://127.0.0.1:4100",
      fetchImplementation,
    });

    expect(catalog.champions.map((entry) => entry.name)).toEqual(["Aatrox", "Zed"]);
    expect(fetchImplementation).toHaveBeenCalledTimes(2);
    expect(fetchImplementation.mock.calls[0]?.[1]?.headers).toMatchObject({
      authorization: "Bearer verified-token",
    });
    expect(String(fetchImplementation.mock.calls[1]?.[0])).toContain("cursor=238");
  });

  it("maps the official Data Dragon fallback", async () => {
    const response = {
      version: "16.13.1",
      data: {
        MonkeyKing: {
          id: "MonkeyKing",
          key: "62",
          name: "Wukong",
          title: "the Monkey King",
          blurb: "Test blurb",
          tags: ["Fighter"],
          partype: "Mana",
          info: { attack: 8 },
          stats: { hp: 610 },
          image: { full: "MonkeyKing.png" },
        },
      },
    };
    const fetchImplementation = vi.fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify(response), { status: 200 }));

    const catalog = await fetchOfficialChampionCatalog("16.13.1", "en_US", fetchImplementation);

    expect(catalog.source).toBe("riot-data-dragon");
    expect(catalog.champions[0]).toMatchObject({
      championId: 62,
      dataDragonId: "MonkeyKing",
      name: "Wukong",
      imageFile: "MonkeyKing.png",
    });
  });

  it("paginates and deduplicates the official patch registry", async () => {
    const entry = (version: string, analyticalPatch: string, registryPosition: number, hasSnapshot = false) => ({
      version,
      family: "semantic",
      versionParts: { major: 16, minor: Number(analyticalPatch.split(".")[1]), build: Number(version.split(".")[2]) },
      analyticalPatch,
      registryPosition,
      available: true,
      hasSnapshot,
      firstDiscoveredAt: "2026-07-13T00:00:00.000Z",
      lastSeenAt: "2026-07-13T00:00:00.000Z",
    });
    const fetchImplementation = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        items: [entry("16.13.1", "16.13", 0, true), entry("16.13.0", "16.13", 1)],
        nextCursor: 1,
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        items: [entry("16.12.1", "16.12", 2)],
        nextCursor: null,
      }), { status: 200 }));

    const patches = await fetchPatchRegistry({
      session: { organizationId: "3", accessToken: "verified-token" },
      baseUrl: "http://127.0.0.1:4100",
      fetchImplementation,
    });

    expect(patches.map((patch) => patch.version)).toEqual(["16.13.1", "16.12.1"]);
    expect(patches[0]?.hasSnapshot).toBe(true);
    expect(String(fetchImplementation.mock.calls[1]?.[0])).toContain("cursor=1");
  });
});
