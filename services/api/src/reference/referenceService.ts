import type { DatabaseClient } from "../database/client";
import type { TenantTransaction } from "../database/tenantTransaction";
import { ApiError } from "../errors/apiError";
import { withOrganizationPermission } from "../organizations/organizationAccess";
import { decodePatchCursor, encodePatchCursor } from "./cursor";
import type { ChampionListQuery, ItemListQuery, PatchRegistryQuery } from "./schemas";

interface PatchLocaleSummary {
  readonly locale: string;
  readonly championCount: number;
  readonly itemCount: number;
  readonly manifestSha256: string;
  readonly qualityStatus: string;
  readonly refreshedAt: string;
}

interface PatchRow {
  readonly id: string;
  readonly data_dragon_version: string;
  readonly version_major: number;
  readonly version_minor: number;
  readonly version_build: number;
  readonly first_discovered_at: Date;
  readonly last_ingested_at: Date | null;
  readonly locales: readonly PatchLocaleSummary[];
}

interface PatchLocaleRow {
  readonly patch_id: string;
  readonly data_dragon_version: string;
  readonly locale: string;
  readonly manifest_sha256: string;
  readonly champion_count: number;
  readonly item_count: number;
  readonly active_ingestion_run_id: string;
  readonly quality_status: string;
  readonly refreshed_at: Date;
}

interface PatchRegistryRow {
  readonly version: string;
  readonly version_family: "semantic" | "legacy";
  readonly version_major: number | null;
  readonly version_minor: number | null;
  readonly version_build: number | null;
  readonly registry_position: number;
  readonly is_available: boolean;
  readonly first_discovered_at: Date;
  readonly last_seen_at: Date;
  readonly has_snapshot: boolean;
}

interface QualityCheckRow {
  readonly check_name: string;
  readonly status: string;
  readonly observed: Readonly<Record<string, number | string | boolean>>;
  readonly expectation: string;
  readonly details: readonly string[];
}

interface FreshnessRow {
  readonly id: string;
  readonly source: string;
  readonly locale: string;
  readonly official_version: string;
  readonly ingested_version: string | null;
  readonly status: string;
  readonly lag_versions: number | null;
  readonly registry_sha256: string;
  readonly checked_at: Date;
}

interface ChampionRow {
  readonly champion_id: number;
  readonly data_dragon_id: string;
  readonly name: string;
  readonly title: string;
  readonly blurb: string;
  readonly tags: readonly string[];
  readonly resource_type: string;
  readonly info: Readonly<Record<string, number>>;
  readonly stats: Readonly<Record<string, number>>;
  readonly image_file: string;
}

interface ItemRow {
  readonly item_id: number;
  readonly name: string;
  readonly plain_text: string;
  readonly tags: readonly string[];
  readonly from_item_ids: readonly number[];
  readonly into_item_ids: readonly number[];
  readonly maps: Readonly<Record<string, boolean>>;
  readonly stats: Readonly<Record<string, number>>;
  readonly purchasable: boolean;
  readonly base_gold: number;
  readonly total_gold: number;
  readonly sell_gold: number;
  readonly is_displayable: boolean;
  readonly image_file: string;
}

export class ReferenceService {
  constructor(private readonly database: DatabaseClient) {}

  listPatchRegistry(
    organizationId: string,
    subject: string,
    query: PatchRegistryQuery,
  ) {
    return withOrganizationPermission(
      this.database,
      organizationId,
      subject,
      "organization:read",
      async (transaction) => {
        const rows = await transaction<PatchRegistryRow[]>`
          select entries.version, entries.version_family, entries.version_major,
            entries.version_minor, entries.version_build, entries.registry_position,
            entries.is_available, entries.first_discovered_at, entries.last_seen_at,
            (patches.id is not null and patches.last_ingested_at is not null) as has_snapshot
          from riot_static.patch_registry_entries entries
          left join riot_static.patches patches
            on patches.data_dragon_version = entries.version
          where entries.is_available
            and entries.registry_position > ${query.cursor ?? -1}
            and (${query.family === "all"} or entries.version_family = ${query.family})
          order by entries.registry_position, entries.version
          limit ${query.limit + 1}
        `;
        const hasNextPage = rows.length > query.limit;
        const visibleRows = hasNextPage ? rows.slice(0, query.limit) : rows;
        return {
          items: visibleRows.map(mapPatchRegistryEntry),
          nextCursor: hasNextPage ? visibleRows.at(-1)?.registry_position ?? null : null,
        };
      },
    );
  }

  listPatches(
    organizationId: string,
    subject: string,
    cursorValue: string | undefined,
    limit: number,
  ) {
    const cursor = decodePatchCursor(cursorValue);
    return withOrganizationPermission(
      this.database,
      organizationId,
      subject,
      "organization:read",
      async (transaction) => {
        const rows = await transaction<PatchRow[]>`
          select
            p.id,
            p.data_dragon_version,
            p.version_major,
            p.version_minor,
            p.version_build,
            p.first_discovered_at,
            p.last_ingested_at,
            coalesce(
              jsonb_agg(
                jsonb_build_object(
                  'locale', pl.locale,
                  'championCount', pl.champion_count,
                  'itemCount', pl.item_count,
                  'manifestSha256', pl.manifest_sha256,
                  'qualityStatus', active_run.quality_status,
                  'refreshedAt', pl.refreshed_at
                ) order by pl.locale
              ) filter (where pl.locale is not null),
              '[]'::jsonb
            ) as locales
          from riot_static.patches p
          left join riot_static.patch_locales pl on pl.patch_id = p.id
          left join riot_static.ingestion_runs active_run on active_run.id = pl.active_ingestion_run_id
          where (
            ${cursor === null}
            or (p.version_major, p.version_minor, p.version_build, p.id) < (
              ${cursor?.major ?? 2_147_483_647},
              ${cursor?.minor ?? 2_147_483_647},
              ${cursor?.build ?? 2_147_483_647},
              ${cursor?.id ?? "9223372036854775807"}
            )
          )
          group by p.id
          order by p.version_major desc, p.version_minor desc, p.version_build desc, p.id desc
          limit ${limit + 1}
        `;

        const hasNextPage = rows.length > limit;
        const visibleRows = hasNextPage ? rows.slice(0, limit) : rows;
        const lastRow = visibleRows.at(-1);
        return {
          items: visibleRows.map(mapPatch),
          nextCursor: hasNextPage && lastRow
            ? encodePatchCursor({
                major: lastRow.version_major,
                minor: lastRow.version_minor,
                build: lastRow.version_build,
                id: lastRow.id,
              })
            : null,
        };
      },
    );
  }

  listChampions(
    organizationId: string,
    subject: string,
    version: string,
    query: ChampionListQuery,
  ) {
    return withOrganizationPermission(
      this.database,
      organizationId,
      subject,
      "organization:read",
      async (transaction) => {
        const patch = await requirePatchLocale(transaction, version, query.locale);
        const searchPattern = query.search ? `%${escapeLike(query.search)}%` : "";
        const tag = query.tag ?? "";
        const rows = await transaction<ChampionRow[]>`
          select
            champion_id,
            data_dragon_id,
            name,
            title,
            blurb,
            tags,
            resource_type,
            info,
            stats,
            image_file
          from riot_static.champion_versions
          where patch_id = ${patch.patch_id}
            and locale = ${query.locale}
            and champion_id > ${query.cursor ?? 0}
            and (
              ${query.search === undefined}
              or name ilike ${searchPattern} escape '\'
              or data_dragon_id ilike ${searchPattern} escape '\'
            )
            and (${query.tag === undefined} or ${tag} = any(tags))
          order by champion_id
          limit ${query.limit + 1}
        `;

        return catalogPage(patch, rows, query.limit, mapChampion, (row) => row.champion_id);
      },
    );
  }

  listItems(
    organizationId: string,
    subject: string,
    version: string,
    query: ItemListQuery,
  ) {
    return withOrganizationPermission(
      this.database,
      organizationId,
      subject,
      "organization:read",
      async (transaction) => {
        const patch = await requirePatchLocale(transaction, version, query.locale);
        const searchPattern = query.search ? `%${escapeLike(query.search)}%` : "";
        const tag = query.tag ?? "";
        const rows = await transaction<ItemRow[]>`
          select
            item_id,
            name,
            plain_text,
            tags,
            from_item_ids,
            into_item_ids,
            maps,
            stats,
            purchasable,
            base_gold,
            total_gold,
            sell_gold,
            is_displayable,
            image_file
          from riot_static.item_versions
          where patch_id = ${patch.patch_id}
            and locale = ${query.locale}
            and item_id > ${query.cursor ?? 0}
            and (${query.includeInternal} or is_displayable)
            and (${query.purchasable === undefined} or purchasable = ${query.purchasable ?? false})
            and (${query.search === undefined} or name ilike ${searchPattern} escape '\')
            and (${query.tag === undefined} or ${tag} = any(tags))
          order by item_id
          limit ${query.limit + 1}
        `;

        return catalogPage(patch, rows, query.limit, mapItem, (row) => row.item_id);
      },
    );
  }

  getQualityReport(
    organizationId: string,
    subject: string,
    version: string,
    locale: string,
  ) {
    return withOrganizationPermission(
      this.database,
      organizationId,
      subject,
      "organization:read",
      async (transaction) => {
        const patch = await requirePatchLocale(transaction, version, locale);
        const checks = await transaction<QualityCheckRow[]>`
          select check_name, status, observed, expectation, details
          from riot_static.quality_checks
          where ingestion_run_id = ${patch.active_ingestion_run_id}
          order by check_name
        `;
        return {
          patch: mapPatchLocale(patch),
          status: patch.quality_status,
          checks: checks.map((check) => ({
            name: check.check_name,
            status: check.status,
            observed: check.observed,
            expectation: check.expectation,
            details: check.details,
          })),
        };
      },
    );
  }

  getFreshness(organizationId: string, subject: string, locale: string) {
    return withOrganizationPermission(
      this.database,
      organizationId,
      subject,
      "organization:read",
      async (transaction) => {
        const rows = await transaction<FreshnessRow[]>`
          select
            id,
            source,
            locale,
            official_version,
            ingested_version,
            status,
            lag_versions,
            registry_sha256,
            checked_at
          from riot_static.source_freshness_checks
          where source = 'data_dragon' and locale = ${locale}
          order by checked_at desc, id desc
          limit 1
        `;
        const row = rows[0];
        if (!row) {
          throw new ApiError(
            404,
            "REFERENCE_FRESHNESS_NOT_FOUND",
            "No freshness check is available for the requested locale",
          );
        }
        return {
          id: row.id,
          source: row.source,
          locale: row.locale,
          officialVersion: row.official_version,
          ingestedVersion: row.ingested_version,
          status: row.status,
          lagVersions: row.lag_versions,
          registrySha256: row.registry_sha256,
          checkedAt: row.checked_at.toISOString(),
        };
      },
    );
  }
}

async function requirePatchLocale(
  transaction: TenantTransaction,
  version: string,
  locale: string,
): Promise<PatchLocaleRow> {
  const rows = await transaction<PatchLocaleRow[]>`
    select
      p.id as patch_id,
      p.data_dragon_version,
      pl.locale,
      pl.manifest_sha256,
      pl.champion_count,
      pl.item_count,
      pl.active_ingestion_run_id,
      active_run.quality_status,
      pl.refreshed_at
    from riot_static.patches p
    join riot_static.patch_locales pl on pl.patch_id = p.id
    join riot_static.ingestion_runs active_run on active_run.id = pl.active_ingestion_run_id
    where p.data_dragon_version = ${version} and pl.locale = ${locale}
  `;
  const patch = rows[0];
  if (!patch) {
    throw new ApiError(
      404,
      "REFERENCE_PATCH_LOCALE_NOT_FOUND",
      "The requested patch and locale are not available",
    );
  }
  return patch;
}

function catalogPage<Row, Item>(
  patch: PatchLocaleRow,
  rows: readonly Row[],
  limit: number,
  mapper: (row: Row) => Item,
  getId: (row: Row) => number,
) {
  const hasNextPage = rows.length > limit;
  const visibleRows = hasNextPage ? rows.slice(0, limit) : rows;
  const lastRow = visibleRows.at(-1);
  return {
    patch: mapPatchLocale(patch),
    items: visibleRows.map(mapper),
    nextCursor: hasNextPage && lastRow ? String(getId(lastRow)) : null,
  };
}

function mapPatchLocale(patch: PatchLocaleRow) {
  return {
    version: patch.data_dragon_version,
    locale: patch.locale,
    manifestSha256: patch.manifest_sha256,
    championCount: patch.champion_count,
    itemCount: patch.item_count,
    qualityStatus: patch.quality_status,
    refreshedAt: patch.refreshed_at.toISOString(),
  };
}

function mapPatchRegistryEntry(row: PatchRegistryRow) {
  return {
    version: row.version,
    family: row.version_family,
    versionParts: row.version_major === null ? null : {
      major: row.version_major,
      minor: row.version_minor,
      build: row.version_build,
    },
    analyticalPatch: row.version_major === null ? null : `${row.version_major}.${row.version_minor}`,
    registryPosition: row.registry_position,
    available: row.is_available,
    hasSnapshot: row.has_snapshot,
    firstDiscoveredAt: row.first_discovered_at.toISOString(),
    lastSeenAt: row.last_seen_at.toISOString(),
  };
}

function mapPatch(row: PatchRow) {
  return {
    version: row.data_dragon_version,
    versionParts: {
      major: row.version_major,
      minor: row.version_minor,
      build: row.version_build,
    },
    locales: row.locales,
    firstDiscoveredAt: row.first_discovered_at.toISOString(),
    lastIngestedAt: row.last_ingested_at?.toISOString() ?? null,
  };
}

function mapChampion(row: ChampionRow) {
  return {
    championId: row.champion_id,
    dataDragonId: row.data_dragon_id,
    name: row.name,
    title: row.title,
    blurb: row.blurb,
    tags: row.tags,
    resourceType: row.resource_type,
    info: row.info,
    stats: row.stats,
    imageFile: row.image_file,
  };
}

function mapItem(row: ItemRow) {
  return {
    itemId: row.item_id,
    name: row.name,
    plainText: row.plain_text,
    tags: row.tags,
    recipe: { from: row.from_item_ids, into: row.into_item_ids },
    maps: row.maps,
    stats: row.stats,
    gold: {
      purchasable: row.purchasable,
      base: row.base_gold,
      total: row.total_gold,
      sell: row.sell_gold,
    },
    isDisplayable: row.is_displayable,
    imageFile: row.image_file,
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}
