import { createHash, randomInt, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app";
import type { IdentityVerifier } from "../auth/identity";
import { createDatabaseClient, createDatabaseReadinessProbe, type DatabaseClient } from "../database/client";

const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
const runtimeUrl = process.env.TEST_DATABASE_RUNTIME_URL;
const integrationDescribe = adminUrl && runtimeUrl ? describe : describe.skip;

integrationDescribe("authenticated Riot reference API", () => {
  let adminDatabase: DatabaseClient;
  let runtimeDatabase: DatabaseClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let organizationId: string;
  let patchId: string;
  let secondaryPatchId: string;
  let ingestionRunId: string;
  let sourceDocumentId: string;
  let patchRegistrySyncId: string;
  let freshnessCheckId: string;
  const version = `2000000000.${randomInt(100_000, 999_999)}.1`;
  const secondaryVersion = `1999999999.${randomInt(100_000, 999_999)}.1`;
  const championId = randomInt(1_500_000_000, 1_600_000_000);
  const itemId = randomInt(1_600_000_001, 1_700_000_000);
  const sourceSha = createHash("sha256").update(randomUUID()).digest("hex");

  const identityVerifier: IdentityVerifier = {
    verify: (token) => {
      if (token === "member-token") {
        return Promise.resolve({ subject: "reference-member", issuer: "integration-test" });
      }
      if (token === "outsider-token") {
        return Promise.resolve({ subject: "reference-outsider", issuer: "integration-test" });
      }
      return Promise.reject(new Error("invalid test token"));
    },
  };

  beforeAll(async () => {
    adminDatabase = createDatabaseClient(adminUrl!, 2);
    runtimeDatabase = createDatabaseClient(runtimeUrl!, 2);
    const suffix = randomUUID().slice(0, 8);

    const organizations = await adminDatabase<{ id: string }[]>`
      insert into app.organizations (name, slug)
      values ('Reference Integration', ${`reference-integration-${suffix}`})
      returning id
    `;
    organizationId = organizations[0]!.id;
    await adminDatabase`
      insert into app.organization_memberships (organization_id, user_subject, role)
      values (${organizationId}, 'reference-member', 'viewer')
    `;

    const patches = await adminDatabase<{ id: string; data_dragon_version: string }[]>`
      insert into riot_static.patches (
        data_dragon_version,
        version_major,
        version_minor,
        version_build,
        source_url,
        first_discovered_at,
        last_ingested_at
      ) values
      (
        ${version}, 2000000000, ${Number(version.split(".")[1])}, 1,
        'https://example.test/api/versions.json', now(), now()
      ),
      (
        ${secondaryVersion}, 1999999999, ${Number(secondaryVersion.split(".")[1])}, 1,
        'https://example.test/api/versions.json', now(), now()
      )
      returning id, data_dragon_version
    `;
    patchId = patches.find((patch) => patch.data_dragon_version === version)!.id;
    secondaryPatchId = patches.find((patch) => patch.data_dragon_version === secondaryVersion)!.id;

    const runs = await adminDatabase<{ id: string }[]>`
      insert into riot_static.ingestion_runs (
        patch_id,
        source,
        locale,
        schema_version,
        manifest_sha256,
        status,
        quality_status,
        counts,
        started_at,
        finished_at
      ) values (
        ${patchId},
        'data_dragon',
        'en_US',
        1,
        ${sourceSha},
        'completed',
        'warning',
        ${adminDatabase.json({ champions: 2, items: 3 })},
        now(),
        now()
      )
      returning id
    `;
    ingestionRunId = runs[0]!.id;

    const documents = await adminDatabase<{ id: string }[]>`
      insert into riot_static.source_documents (
        sha256,
        byte_size,
        payload,
        first_source_url,
        first_fetched_at
      ) values (
        ${sourceSha},
        2,
        ${adminDatabase.json({})},
        'https://example.test/catalog.json',
        now()
      )
      returning id
    `;
    sourceDocumentId = documents[0]!.id;
    const registrySyncs = await adminDatabase<{ id: string }[]>`
      insert into riot_static.patch_registry_syncs (
        source_document_id, registry_sha256, version_count,
        semantic_version_count, legacy_version_count, fetched_at
      ) values (${sourceDocumentId}, ${sourceSha}, 1, 1, 0, now())
      returning id
    `;
    patchRegistrySyncId = registrySyncs[0]!.id;
    await adminDatabase`
      insert into riot_static.patch_registry_entries (
        version, version_family, version_major, version_minor, version_build,
        registry_position, latest_sync_id, first_discovered_at, last_seen_at
      ) values (
        ${version}, 'semantic', 2000000000, ${Number(version.split(".")[1])}, 1,
        999999, ${patchRegistrySyncId}, now(), now()
      )
    `;
    await adminDatabase`
      insert into riot_static.quality_checks (
        ingestion_run_id,
        check_name,
        status,
        observed,
        expectation,
        details
      ) values
        (
          ${ingestionRunId}, 'champion_count', 'passed',
          ${adminDatabase.json({ count: 2 })}, 'count is at least 1', '[]'::jsonb
        ),
        (
          ${ingestionRunId}, 'unnamed_items', 'warning',
          ${adminDatabase.json({ affected: 1, total: 3 })}, 'ratio is at most 0.5',
          ${adminDatabase.json([String(itemId + 2)])}
        )
    `;
    await adminDatabase`
      insert into riot_static.ingestion_run_documents (
        ingestion_run_id,
        document_type,
        source_document_id,
        source_url,
        fetched_at
      ) values (
        ${ingestionRunId},
        'champions',
        ${sourceDocumentId},
        'https://example.test/catalog.json',
        now()
      )
    `;

    await adminDatabase`
      insert into riot_static.champions (id, first_seen_at, last_seen_at)
      values (${championId}, now(), now()), (${championId + 1}, now(), now())
    `;
    await adminDatabase`
      insert into riot_static.champion_versions (
        patch_id,
        locale,
        champion_id,
        ingestion_run_id,
        source_document_id,
        data_dragon_id,
        name,
        title,
        blurb,
        tags,
        resource_type,
        info,
        stats,
        image_file
      ) values
      (
        ${patchId}, 'en_US', ${championId}, ${ingestionRunId}, ${sourceDocumentId},
        'ArcMage', 'Arc Mage', 'the measured', 'Reference champion one.', array['Mage'],
        'Mana', ${adminDatabase.json({ magic: 8 })}, ${adminDatabase.json({ hp: 600 })}, 'ArcMage.png'
      ),
      (
        ${patchId}, 'en_US', ${championId + 1}, ${ingestionRunId}, ${sourceDocumentId},
        'SteelGuard', 'Steel Guard', 'the stable', 'Reference champion two.', array['Tank'],
        'Mana', ${adminDatabase.json({ defense: 8 })}, ${adminDatabase.json({ hp: 700 })}, 'SteelGuard.png'
      )
    `;

    await adminDatabase`
      insert into riot_static.items (id, first_seen_at, last_seen_at)
      values
        (${itemId}, now(), now()),
        (${itemId + 1}, now(), now()),
        (${itemId + 2}, now(), now())
    `;
    await adminDatabase`
      insert into riot_static.item_versions (
        patch_id,
        locale,
        item_id,
        ingestion_run_id,
        source_document_id,
        name,
        description_markup,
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
      ) values
      (
        ${patchId}, 'en_US', ${itemId}, ${ingestionRunId}, ${sourceDocumentId},
        'Arc Focus', '<mainText>Unsafe markup</mainText>', 'Safe plain text',
        array['AbilityPower'], '{}'::integer[], array[${itemId + 1}]::integer[],
        ${adminDatabase.json({ "11": true })}, ${adminDatabase.json({ abilityPower: 40 })},
        true, 400, 1200, 840, true, 'ArcFocus.png'
      ),
      (
        ${patchId}, 'en_US', ${itemId + 1}, ${ingestionRunId}, ${sourceDocumentId},
        'Guard Plate', '<mainText>Unsafe markup</mainText>', 'Safe defense text',
        array['Armor'], array[${itemId}]::integer[], '{}'::integer[],
        ${adminDatabase.json({ "11": true })}, ${adminDatabase.json({ armor: 30 })},
        false, 300, 800, 560, true, 'GuardPlate.png'
      ),
      (
        ${patchId}, 'en_US', ${itemId + 2}, ${ingestionRunId}, ${sourceDocumentId},
        '', '', '', '{}'::text[], '{}'::integer[], '{}'::integer[],
        ${adminDatabase.json({ "11": false })}, ${adminDatabase.json({})},
        false, 0, 0, 0, false, 'Internal.png'
      )
    `;
    await adminDatabase`
      insert into riot_static.patch_locales (
        patch_id,
        locale,
        active_ingestion_run_id,
        manifest_sha256,
        champion_count,
        item_count,
        refreshed_at
      ) values (${patchId}, 'en_US', ${ingestionRunId}, ${sourceSha}, 2, 3, now())
    `;
    const freshnessChecks = await adminDatabase<{ id: string }[]>`
      insert into riot_static.source_freshness_checks (
        source,
        locale,
        official_version,
        ingested_version,
        status,
        lag_versions,
        registry_sha256,
        checked_at
      ) values ('data_dragon', 'en_US', ${version}, ${version}, 'current', 0, ${sourceSha}, now())
      returning id
    `;
    freshnessCheckId = freshnessChecks[0]!.id;

    app = await buildApp({
      readinessProbe: createDatabaseReadinessProbe(runtimeDatabase),
      database: runtimeDatabase,
      identityVerifier,
    });
  });

  afterAll(async () => {
    await (app as typeof app | undefined)?.close();
    await adminDatabase`delete from app.organizations where id = ${organizationId}`;
    await adminDatabase`
      delete from riot_static.source_freshness_checks where id = ${freshnessCheckId}
    `;
    await adminDatabase`delete from riot_static.patch_locales where patch_id = ${patchId}`;
    await adminDatabase`delete from riot_static.champion_versions where patch_id = ${patchId}`;
    await adminDatabase`delete from riot_static.item_versions where patch_id = ${patchId}`;
    await adminDatabase`
      delete from riot_static.ingestion_run_documents where ingestion_run_id = ${ingestionRunId}
    `;
    await adminDatabase`delete from riot_static.ingestion_runs where id = ${ingestionRunId}`;
    await adminDatabase`delete from riot_static.patches where id in (${patchId}, ${secondaryPatchId})`;
    await adminDatabase`delete from riot_static.patch_registry_entries where version = ${version}`;
    await adminDatabase`delete from riot_static.patch_registry_syncs where id = ${patchRegistrySyncId}`;
    await adminDatabase`
      delete from riot_static.champions where id in (${championId}, ${championId + 1})
    `;
    await adminDatabase`
      delete from riot_static.items where id in (${itemId}, ${itemId + 1}, ${itemId + 2})
    `;
    await adminDatabase`delete from riot_static.source_documents where id = ${sourceDocumentId}`;
    await Promise.all([
      runtimeDatabase.end({ timeout: 5 }),
      adminDatabase.end({ timeout: 5 }),
    ]);
  });

  it("requires both authentication and organization membership", async () => {
    const path = `/v1/organizations/${organizationId}/reference/patches`;
    const anonymous = await app.inject({ method: "GET", url: path });
    const outsider = await app.inject({
      method: "GET",
      url: path,
      headers: { authorization: "Bearer outsider-token" },
    });

    expect(anonymous.statusCode).toBe(401);
    expect(outsider.statusCode).toBe(403);
  });

  it("paginates patches by semantic version with an opaque cursor", async () => {
    const headers = { authorization: "Bearer member-token" };
    const first = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/reference/patches?limit=1`,
      headers,
    });
    const firstBody = first.json<{
      items: { version: string; locales: unknown[] }[];
      nextCursor: string | null;
    }>();

    expect(first.statusCode).toBe(200);
    expect(firstBody.items[0]).toMatchObject({ version, locales: [{ championCount: 2, itemCount: 3 }] });
    expect(firstBody.nextCursor).not.toBeNull();

    const second = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/reference/patches?limit=1&cursor=${firstBody.nextCursor}`,
      headers,
    });
    expect(second.statusCode).toBe(200);
    expect(second.json<{ items: { version: string }[] }>().items[0]?.version).not.toBe(version);
  });

  it("lists the official patch registry with analytical identities", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/reference/patch-registry?cursor=999998&limit=1`,
      headers: { authorization: "Bearer member-token" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      items: [{
        version,
        family: "semantic",
        analyticalPatch: version.split(".").slice(0, 2).join("."),
        hasSnapshot: true,
      }],
    });
  });

  it("filters and cursor-paginates champions without raw source data", async () => {
    const headers = { authorization: "Bearer member-token" };
    const base = `/v1/organizations/${organizationId}/reference/patches/${version}/champions`;
    const first = await app.inject({ method: "GET", url: `${base}?limit=1`, headers });
    const firstBody = first.json<{
      items: { championId: number; name: string; payload?: unknown }[];
      nextCursor: string | null;
    }>();

    expect(first.statusCode).toBe(200);
    expect(firstBody.items[0]).toMatchObject({ championId, name: "Arc Mage" });
    expect(firstBody.items[0]).not.toHaveProperty("payload");
    expect(firstBody.nextCursor).toBe(String(championId));

    const filtered = await app.inject({
      method: "GET",
      url: `${base}?search=steel&tag=Tank`,
      headers,
    });
    expect(filtered.json<{ items: { name: string }[] }>().items).toEqual([
      expect.objectContaining({ name: "Steel Guard" }),
    ]);
  });

  it("excludes internal items and never returns source markup", async () => {
    const headers = { authorization: "Bearer member-token" };
    const base = `/v1/organizations/${organizationId}/reference/patches/${version}/items`;
    const defaultResponse = await app.inject({ method: "GET", url: base, headers });
    const defaultItems = defaultResponse.json<{
      items: { name: string; descriptionMarkup?: string; plainText: string }[];
    }>().items;

    expect(defaultItems).toHaveLength(2);
    expect(defaultItems[0]).not.toHaveProperty("descriptionMarkup");
    expect(defaultItems[0]?.plainText).toBe("Safe plain text");

    const filtered = await app.inject({
      method: "GET",
      url: `${base}?purchasable=true&tag=AbilityPower`,
      headers,
    });
    expect(filtered.json<{ items: { name: string }[] }>().items).toEqual([
      expect.objectContaining({ name: "Arc Focus" }),
    ]);

    const withInternal = await app.inject({
      method: "GET",
      url: `${base}?includeInternal=true`,
      headers,
    });
    expect(withInternal.json<{ items: { isDisplayable: boolean }[] }>().items).toHaveLength(3);
    expect(withInternal.json<{ items: { isDisplayable: boolean }[] }>().items)
      .toContainEqual(expect.objectContaining({ isDisplayable: false }));
  });

  it("returns a typed 404 for unavailable locales", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/reference/patches/${version}/champions?locale=fr_FR`,
      headers: { authorization: "Bearer member-token" },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: "REFERENCE_PATCH_LOCALE_NOT_FOUND" });
  });

  it("returns source-backed quality checks for the active snapshot", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/reference/patches/${version}/quality`,
      headers: { authorization: "Bearer member-token" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      patch: { version, locale: "en_US", qualityStatus: "warning" },
      status: "warning",
      checks: [
        { name: "champion_count", status: "passed" },
        { name: "unnamed_items", status: "warning" },
      ],
    });
  });

  it("returns the latest persisted Data Dragon freshness", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/organizations/${organizationId}/reference/freshness?locale=en_US`,
      headers: { authorization: "Bearer member-token" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      source: "data_dragon",
      locale: "en_US",
      officialVersion: version,
      ingestedVersion: version,
      status: "current",
      lagVersions: 0,
      registrySha256: sourceSha,
    });
  });
});
