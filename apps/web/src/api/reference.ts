import { z } from "zod";

import { championPortraitAssetPath, DATA_DRAGON_VERSION } from "../config/dataDragon";
import { API_BASE_URL } from "./client";

const championReferenceSchema = z.object({
  championId: z.number().int().positive(),
  dataDragonId: z.string().min(1),
  name: z.string().min(1),
  title: z.string(),
  blurb: z.string(),
  tags: z.array(z.string()),
  resourceType: z.string(),
  info: z.record(z.string(), z.number()),
  stats: z.record(z.string(), z.number()),
  imageFile: z.string().min(1),
});

const referencePageSchema = z.object({
  patch: z.object({
    version: z.string(),
    locale: z.string(),
    manifestSha256: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  items: z.array(championReferenceSchema),
  nextCursor: z.string().nullable(),
});

const patchRegistryEntrySchema = z.object({
  version: z.string().min(1),
  family: z.enum(["semantic", "legacy"]),
  versionParts: z.object({
    major: z.number().int().nonnegative(),
    minor: z.number().int().nonnegative(),
    build: z.number().int().nonnegative(),
  }).nullable(),
  analyticalPatch: z.string().regex(/^[0-9]+\.[0-9]+$/).nullable(),
  registryPosition: z.number().int().nonnegative(),
  available: z.boolean(),
  hasSnapshot: z.boolean(),
  firstDiscoveredAt: z.string(),
  lastSeenAt: z.string(),
});

const patchRegistryPageSchema = z.object({
  items: z.array(patchRegistryEntrySchema),
  nextCursor: z.number().int().nonnegative().nullable(),
});

const dataDragonChampionSchema = z.object({
  id: z.string().min(1),
  key: z.string().regex(/^[0-9]+$/),
  name: z.string().min(1),
  title: z.string(),
  blurb: z.string(),
  tags: z.array(z.string()),
  partype: z.string(),
  info: z.record(z.string(), z.number()),
  stats: z.record(z.string(), z.number()),
  image: z.object({ full: z.string().min(1) }).passthrough(),
});

const dataDragonCatalogSchema = z.object({
  version: z.string(),
  data: z.record(z.string(), dataDragonChampionSchema),
});
const dataDragonItemCatalogSchema = z.object({
  version: z.string(),
  data: z.record(z.string(), z.object({
    name: z.string().min(1),
    description: z.string(),
    plaintext: z.string(),
    image: z.object({ full: z.string().min(1) }).passthrough(),
  }).passthrough()),
});

export type ChampionReference = z.infer<typeof championReferenceSchema>;
export type PatchRegistryEntry = z.infer<typeof patchRegistryEntrySchema>;
export interface ItemReference {
  readonly itemId: number;
  readonly name: string;
  readonly plainText: string;
  readonly imageFile: string;
}

export interface ReferenceSession {
  readonly organizationId: string;
  readonly accessToken: string;
}

export interface ChampionCatalog {
  readonly source: "platform" | "riot-data-dragon";
  readonly version: string;
  readonly locale: string;
  readonly manifestSha256: string | null;
  readonly champions: readonly ChampionReference[];
}

interface CatalogRequestOptions {
  readonly session: ReferenceSession;
  readonly version?: string;
  readonly locale?: string;
  readonly baseUrl?: string;
  readonly fetchImplementation?: typeof fetch;
}

interface PatchRegistryRequestOptions {
  readonly session: ReferenceSession;
  readonly baseUrl?: string;
  readonly fetchImplementation?: typeof fetch;
}

export async function fetchPatchRegistry({
  session,
  baseUrl = API_BASE_URL,
  fetchImplementation = fetch,
}: PatchRegistryRequestOptions): Promise<readonly PatchRegistryEntry[]> {
  const entries: PatchRegistryEntry[] = [];
  let cursor: number | null = null;

  for (let pageNumber = 0; pageNumber < 10; pageNumber += 1) {
    const url = new URL(
      `/v1/organizations/${encodeURIComponent(session.organizationId)}/reference/patch-registry`,
      `${baseUrl}/`,
    );
    url.searchParams.set("family", "semantic");
    url.searchParams.set("limit", "100");
    if (cursor !== null) url.searchParams.set("cursor", String(cursor));

    const response = await fetchImplementation(url, {
      headers: {
        accept: "application/json",
        authorization: `Bearer ${session.accessToken}`,
      },
      credentials: "omit",
    });
    if (!response.ok) throw new Error(`Patch registry returned ${response.status}`);

    const page = patchRegistryPageSchema.parse(await response.json());
    entries.push(...page.items);
    cursor = page.nextCursor;
    if (cursor === null) return latestBuildPerAnalyticalPatch(entries);
  }

  throw new Error("Patch registry exceeded the pagination safety limit");
}

export async function fetchPlatformChampionCatalog({
  session,
  version = DATA_DRAGON_VERSION,
  locale = "en_US",
  baseUrl = API_BASE_URL,
  fetchImplementation = fetch,
}: CatalogRequestOptions): Promise<ChampionCatalog> {
  const champions: ChampionReference[] = [];
  let cursor: string | null = null;
  let manifestSha256: string | null = null;

  for (let pageNumber = 0; pageNumber < 10; pageNumber += 1) {
    const url = new URL(
      `/v1/organizations/${encodeURIComponent(session.organizationId)}/reference/patches/${encodeURIComponent(version)}/champions`,
      `${baseUrl}/`,
    );
    url.searchParams.set("locale", locale);
    url.searchParams.set("limit", "100");
    if (cursor) url.searchParams.set("cursor", cursor);

    const response = await fetchImplementation(url, {
      headers: {
        accept: "application/json",
        authorization: `Bearer ${session.accessToken}`,
      },
      credentials: "omit",
    });
    if (!response.ok) throw new Error(`Champion catalog returned ${response.status}`);

    const page = referencePageSchema.parse(await response.json());
    if (page.patch.version !== version || page.patch.locale !== locale) {
      throw new Error("Champion catalog patch identity changed during pagination");
    }
    if (manifestSha256 !== null && manifestSha256 !== page.patch.manifestSha256) {
      throw new Error("Champion catalog manifest changed during pagination");
    }

    manifestSha256 = page.patch.manifestSha256;
    champions.push(...page.items);
    cursor = page.nextCursor;
    if (cursor === null) {
      return {
        source: "platform",
        version,
        locale,
        manifestSha256,
        champions: sortChampions(champions),
      };
    }
  }

  throw new Error("Champion catalog exceeded the pagination safety limit");
}

export async function fetchOfficialChampionCatalog(
  version = DATA_DRAGON_VERSION,
  locale = "en_US",
  fetchImplementation: typeof fetch = fetch,
): Promise<ChampionCatalog> {
  const url = `/assets/ddragon/${encodeURIComponent(version)}/data/${encodeURIComponent(locale)}/champion.json`;
  const response = await fetchImplementation(url, {
    headers: { accept: "application/json" },
    credentials: "omit",
  });
  if (!response.ok) throw new Error(`Official champion catalog returned ${response.status}`);

  const catalog = dataDragonCatalogSchema.parse(await response.json());
  if (catalog.version !== version) throw new Error("Official champion catalog version mismatch");

  const champions = Object.values(catalog.data).map((champion): ChampionReference => ({
    championId: Number(champion.key),
    dataDragonId: champion.id,
    name: champion.name,
    title: champion.title,
    blurb: champion.blurb,
    tags: champion.tags,
    resourceType: champion.partype,
    info: champion.info,
    stats: champion.stats,
    imageFile: champion.image.full,
  }));

  return {
    source: "riot-data-dragon",
    version,
    locale,
    manifestSha256: null,
    champions: sortChampions(champions),
  };
}

export async function fetchOfficialItemCatalog(
  version = DATA_DRAGON_VERSION,
  locale = "en_US",
  fetchImplementation: typeof fetch = fetch,
): Promise<readonly ItemReference[]> {
  const url = `/assets/ddragon/${encodeURIComponent(version)}/data/${encodeURIComponent(locale)}/item.json`;
  const response = await fetchImplementation(url, { headers: { accept: "application/json" }, credentials: "omit" });
  if (!response.ok) throw new Error(`Official item catalog returned ${response.status}`);
  const catalog = dataDragonItemCatalogSchema.parse(await response.json());
  if (catalog.version !== version) throw new Error("Official item catalog version mismatch");
  return Object.entries(catalog.data)
    .filter(([itemId]) => /^[0-9]+$/.test(itemId))
    .map(([itemId, item]) => ({
      itemId: Number(itemId),
      name: item.name,
      plainText: item.plaintext,
      imageFile: item.image.full,
    }))
    .sort((left, right) => left.itemId - right.itemId);
}

export function officialChampionPortraitPath(champion: ChampionReference): string {
  return championPortraitAssetPath(champion.dataDragonId);
}

function sortChampions(champions: ChampionReference[]): ChampionReference[] {
  return champions.sort((left, right) => left.name.localeCompare(right.name, "en"));
}

function latestBuildPerAnalyticalPatch(entries: readonly PatchRegistryEntry[]): PatchRegistryEntry[] {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    if (entry.analyticalPatch === null || seen.has(entry.analyticalPatch)) return false;
    seen.add(entry.analyticalPatch);
    return true;
  });
}
