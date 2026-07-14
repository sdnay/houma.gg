import { describe, expect, it } from "vitest";

import { discoverMigrationFiles } from "./migrationFiles";

describe("database migrations", () => {
  it("discovers ordered migrations with stable checksums", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);

    expect(migrations.map((migration) => migration.name)).toEqual([
      "0001_organization_foundation.sql",
      "0002_tenant_query_optimization.sql",
      "0003_riot_static_registry.sql",
      "0004_riot_static_unnamed_items.sql",
      "0005_riot_static_quality_checks.sql",
      "0006_riot_static_freshness.sql",
      "0007_riot_match_foundation.sql",
      "0008_riot_match_team_integrity.sql",
      "0009_riot_match_query_indexes.sql",
      "0010_riot_match_remove_tournament_code.sql",
      "0011_riot_match_batch_runs.sql",
      "0012_riot_match_batch_job_provenance.sql",
      "0013_riot_match_timeline_normalization.sql",
      "0014_riot_match_timeline_query_indexes.sql",
      "0015_riot_match_normalization_quality.sql",
      "0016_riot_match_game_patch.sql",
      "0017_draft_sessions.sql",
      "0018_statistical_baselines.sql",
      "0019_champion_interaction_baselines.sql",
      "0020_champion_priority_scores.sql",
      "0021_private_player_statistical_baselines.sql",
      "0022_player_baseline_schema_access.sql",
      "0023_manual_draft_action_baselines.sql",
      "0024_full_fearless_series.sql",
      "0025_first_selection_draft_order.sql",
      "0026_draft_outcome_model_registry.sql",
      "0027_draft_series_game_results.sql",
      "0028_draft_action_first_selection_context.sql",
      "0029_contextual_item_gameplans.sql",
      "0030_advanced_model_experiments.sql",
      "0031_organization_invitations.sql",
      "0032_ingestion_orchestration.sql",
      "0033_agent_reports.sql",
      "0034_tenant_match_ingestion.sql",
      "0035_esports_reference_catalog.sql",
      "0036_club_discovery_queue.sql",
      "0037_esports_team_catalog.sql",
      "0038_esports_match_catalog.sql",
      "0039_open_esports_intelligence.sql",
      "0040_riot_account_resolution.sql",
      "0041_riot_match_discovery.sql",
      "0042_patch_intelligence_registry.sql",
      "0043_pro_account_coverage.sql",
      "0044_draft_esports_opponents.sql",
      "0045_opponent_scouting_watchlist.sql",
      "0046_public_pro_account_registry.sql",
      "0047_pro_account_registry_permissions.sql",
      "0048_pro_account_registry_rls.sql",
      "0049_community_documented_pro_accounts.sql",
      "0050_riot_account_resolution_read_permissions.sql",
      "0051_match_pro_player_attribution.sql",
      "0052_global_aram_corpus.sql",
    ]);
    expect(migrations[0]?.checksum).toMatch(/^[a-f0-9]{64}$/);
  });

  it("builds an identity-free global ARAM corpus without augment outcomes", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const corpus = migrations.find((migration) => migration.name.includes("global_aram_corpus"));

    expect(corpus?.sql).toContain("create table lol_analytics.aram_corpus_matches");
    expect(corpus?.sql).toContain("create table lol_analytics.aram_champion_item_metrics");
    expect(corpus?.sql).toContain("2400");
    expect(corpus?.sql).toContain("'champion_and_standard_item_outcomes'");
    expect(corpus?.sql).toContain("augment_outcome_metrics_enabled = false");
    expect(corpus?.sql).not.toContain("puuid");
    expect(corpus?.sql).not.toContain("riot_id");
    expect(corpus?.sql).not.toContain("augment_win_rate");
  });

  it("attributes discovered matches to tenant accounts without exposing PUUIDs", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const coverage = migrations.find((migration) => migration.name.includes("pro_account_coverage"));

    expect(coverage?.sql).toContain("create table app.player_account_match_discoveries");
    expect(coverage?.sql).toContain("force row level security");
    expect(coverage?.sql).toContain("public_documentation");
    expect(coverage?.sql).not.toContain("puuid text");
  });

  it("projects only a match-local participant id for visible pro attribution", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const attribution = migrations.find((migration) => migration.name.includes("match_pro_player_attribution"));

    expect(attribution?.sql).toContain("add column participant_id smallint");
    expect(attribution?.sql).toContain("riot_match_private.source_documents");
    expect(attribution?.sql).not.toContain("add column puuid");
  });

  it("keeps opponent scouting tenant-isolated and backfills draft opponents", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const scouting = migrations.find((migration) => migration.name.includes("opponent_scouting_watchlist"));

    expect(scouting?.sql).toContain("create table app.organization_scouting_teams");
    expect(scouting?.sql).toContain("force row level security");
    expect(scouting?.sql).toContain("from app.draft_sessions sessions");
    expect(scouting?.sql).not.toContain("puuid");
  });

  it("keeps public pro Riot IDs ingest-only and requires documented attestations", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const registry = migrations.find((migration) => migration.name.includes("public_pro_account_registry"));

    expect(registry?.sql).toContain("create table esports_reference.pro_player_accounts");
    expect(registry?.sql).toContain("'player_published', 'team_published', 'tournament_published'");
    expect(registry?.sql).toContain("source_url text not null check (source_url like 'https://%')");
    expect(registry?.sql).toContain("to lol_ingest");
    expect(registry?.sql).not.toMatch(/grant select on\s+esports_reference\.pro_player_accounts\s+to lol_api/);
  });

  it("accepts community-documented accounts only through a corrective migration", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const community = migrations.find((migration) => migration.name.includes("community_documented"));

    expect(community?.sql).toContain("'community_documented'");
    expect(community?.sql).toContain("drop constraint if exists");
  });

  it("queues tenant-isolated Riot account resolution without exposing PUUIDs", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const resolution = migrations.find((migration) => migration.name.includes("riot_account_resolution"));

    expect(resolution?.sql).toContain("create table app.riot_account_resolution_jobs");
    expect(resolution?.sql).toContain("riot_account_resolution_claim_idx");
    expect(resolution?.sql).toContain("force row level security");
    expect(resolution?.sql).not.toContain("puuid text");
  });

  it("stores only hashed, expirable and tenant-isolated invitations", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const invitations = migrations[30];

    expect(invitations?.sql).toContain("organization_invitations");
    expect(invitations?.sql).toContain("token_sha256");
    expect(invitations?.sql).toContain("expires_at");
    expect(invitations?.sql).toContain("force row level security");
    expect(invitations?.sql).not.toContain("invitation_token text");
  });

  it("requires paired evidence, costs and rollback for advanced promotion", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const experiments = migrations[29];

    expect(experiments?.sql).toContain("advanced_model_experiments");
    expect(experiments?.sql).toContain("paired_intervals");
    expect(experiments?.sql).toContain("cost_metrics");
    expect(experiments?.sql).toContain("rollback_artifact_sha256");
    expect(experiments?.sql).toContain("evaluation_status = 'passed'");
  });

  it("stores identity-free contextual final item sets", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const gameplans = migrations[28];

    expect(gameplans?.sql).toContain("contextual_item_set_metrics");
    expect(gameplans?.sql).toContain("ally_champion_ids");
    expect(gameplans?.sql).toContain("opponent_champion_ids");
    expect(gameplans?.sql).toContain("item_ids");
    expect(gameplans?.sql).not.toContain("puuid");
  });

  it("conditions manual next-action baselines on First Selection", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const firstSelectionContext = migrations[27];

    expect(firstSelectionContext?.sql).toContain("first_pick_side");
    expect(firstSelectionContext?.sql).toContain("patch, first_pick_side, sequence");
    expect(firstSelectionContext?.sql).toContain("'blue', 'red'");
  });

  it("stores immutable tenant-isolated Full Fearless game results", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const results = migrations[26];

    expect(results?.sql).toContain("draft_series_game_results");
    expect(results?.sql).toContain("winner_team");
    expect(results?.sql).toContain("force row level security");
    expect(results?.sql).toContain("grant select, insert");
    expect(results?.sql).not.toContain("grant delete");
  });

  it("models tenant-isolated full fearless series and champion capital", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const fearless = migrations[23];

    expect(fearless?.sql).toContain("create table app.draft_series");
    expect(fearless?.sql).toContain("full_fearless_global_v1");
    expect(fearless?.sql).toContain("draft_series_tenant_isolation");
    expect(fearless?.sql).toContain("draft_sessions_active_series_game_key");
    expect(fearless?.sql).toContain("series_id bigint");
  });

  it("persists First Selection independently from map side", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const firstSelection = migrations[24];

    expect(firstSelection?.sql).toContain("first_pick_side");
    expect(firstSelection?.sql).toContain("'blue', 'red'");
    expect(firstSelection?.sql).not.toContain("active_side = first_pick_side");
  });

  it("registers outcome models only with explicit evaluation provenance", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const outcome = migrations[25];

    expect(outcome?.sql).toContain("draft_outcome_model_runs");
    expect(outcome?.sql).toContain("evaluation_status");
    expect(outcome?.sql).toContain("artifact_sha256");
    expect(outcome?.sql).toContain("evaluation_status = 'passed'");
    expect(outcome?.sql).toContain("to lol_ingest");
  });

  it("models next actions only from explicitly sequenced manual draft sessions", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const actions = migrations[22];

    expect(actions?.sql).toContain("app.draft_action_baseline_runs");
    expect(actions?.sql).toContain("unseen_champion_probability");
    expect(actions?.sql).toContain("dirichlet_alpha");
    expect(actions?.sql).toContain("app.draft_actions");
    expect(actions?.sql).not.toContain("riot_match.participants");
  });

  it("keeps player identity resolution private while exposing tenant aggregates", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const playerBaselines = migrations[20];

    expect(playerBaselines?.sql).toContain("app_private.analytics_player_account_links");
    expect(playerBaselines?.sql).toContain("to lol_ingest");
    expect(playerBaselines?.sql).not.toContain("analytics_player_account_links() to lol_api");
    expect(playerBaselines?.sql).toContain("app.player_champion_metrics");
    expect(playerBaselines?.sql).toContain("app.team_style_metrics");
    expect(playerBaselines?.sql).toContain("force row level security");
  });

  it("defines conservative confidence-adjusted priority scores", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const priorities = migrations[19];

    expect(priorities?.sql).toContain("meta_priority_score");
    expect(priorities?.sql).toContain("pick_priority_score");
    expect(priorities?.sql).toContain("role_priority_score");
    expect(priorities?.sql).toContain("presence_rate_lower");
  });

  it("stores role-aware regularized synergy and counter metrics", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const interactions = migrations[18];

    expect(interactions?.sql).toContain("champion_synergy_metrics");
    expect(interactions?.sql).toContain("champion_counter_metrics");
    expect(interactions?.sql).toContain("synergy_lift");
    expect(interactions?.sql).toContain("counter_lift");
    expect(interactions?.sql).not.toContain("puuid");
  });

  it("stores versioned identity-free statistical baselines", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const baseline = migrations[17];

    expect(baseline?.sql).toContain("create schema lol_analytics");
    expect(baseline?.sql).toContain("champion_patch_metrics");
    expect(baseline?.sql).toContain("champion_role_metrics");
    expect(baseline?.sql).toContain("source_content_sha256");
    expect(baseline?.sql).toContain("spec_sha256");
    expect(baseline?.sql).not.toContain("puuid");
  });

  it("persists tenant-isolated and revisioned draft sessions", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const drafts = migrations[16];

    expect(drafts?.sql).toContain("create table app.draft_sessions");
    expect(drafts?.sql).toContain("create table app.draft_actions");
    expect(drafts?.sql).toContain("draft_sessions_tenant_isolation");
    expect(drafts?.sql).toContain("revision integer not null default 1");
    expect(drafts?.sql).toContain("draft_actions_active_champion_key");
  });

  it("separates Riot source provenance from normalized snapshots", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const registry = migrations[2];

    expect(registry?.sql).toContain("create schema riot_static");
    expect(registry?.sql).toContain("riot_static.source_documents");
    expect(registry?.sql).toContain("riot_static.patch_locales");
    expect(registry?.sql).toContain("to lol_ingest");
    expect(registry?.sql).toContain("grant select on all tables in schema riot_static to lol_api");
  });

  it("preserves unnamed Riot item records without exposing them as displayable", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const unnamedItems = migrations[3];

    expect(unnamedItems?.sql).toContain("is_displayable boolean");
    expect(unnamedItems?.sql).toContain("where is_displayable");
  });

  it("persists append-only quality checks for every ingestion run", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const qualityChecks = migrations[4];

    expect(qualityChecks?.sql).toContain("quality_status");
    expect(qualityChecks?.sql).toContain("create table riot_static.quality_checks");
    expect(qualityChecks?.sql).toContain("grant select, insert");
  });

  it("keeps an append-only source freshness history", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const freshness = migrations[5];

    expect(freshness?.sql).toContain("source_freshness_checks");
    expect(freshness?.sql).toContain("source_freshness_latest_idx");
    expect(freshness?.sql).toContain("'current', 'stale', 'missing', 'ahead'");
  });

  it("isolates raw Match-V5 documents from the API role", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const matches = migrations[6];

    expect(matches?.sql).toContain("create schema riot_match_private");
    expect(matches?.sql).toContain("grant usage on schema riot_match_private to lol_ingest");
    expect(matches?.sql).not.toContain("grant usage on schema riot_match_private to lol_api");
    expect(matches?.sql).toContain("grant select on riot_match.matches");
  });

  it("enforces participant-to-team integrity for curated matches", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const teamIntegrity = migrations[7];

    expect(teamIntegrity?.sql).toContain("participants_match_team_fkey");
    expect(teamIntegrity?.sql).toContain("references riot_match.teams");
  });

  it("indexes Match-V5 listing cursors and common filters", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const matchIndexes = migrations[8];

    expect(matchIndexes?.sql).toContain("matches_creation_cursor_idx");
    expect(matchIndexes?.sql).toContain("matches_queue_creation_cursor_idx");
    expect(matchIndexes?.sql).toContain("matches_platform_creation_cursor_idx");
  });

  it("keeps tournament lobby codes out of curated Match-V5 rows", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const privateTournamentCode = migrations[9];

    expect(privateTournamentCode?.sql).toContain("drop column tournament_code");
  });

  it("persists bounded Match-V5 batch manifests without API grants", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const batches = migrations[10];

    expect(batches?.sql).toContain("create table riot_match.batch_runs");
    expect(batches?.sql).toContain("requested_count between 1 and 1000");
    expect(batches?.sql).toContain("to lol_ingest");
    expect(batches?.sql).not.toContain("to lol_api");
  });

  it("prevents deletion of ingestion jobs referenced by a finalized batch", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const batchJobProvenance = migrations[11];

    expect(batchJobProvenance?.sql).toContain("batch_entries_ingestion_job_id_fkey");
    expect(batchJobProvenance?.sql).toContain("on delete restrict");
  });

  it("normalizes draft bans and timeline data without player identity", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const timeline = migrations[12];

    expect(timeline?.sql).toContain("create table riot_match.draft_bans");
    expect(timeline?.sql).toContain("create table riot_match.timeline_frames");
    expect(timeline?.sql).toContain("create table riot_match.participant_frames");
    expect(timeline?.sql).toContain("create table riot_match.timeline_events");
    expect(timeline?.sql).not.toContain("puuid");
  });

  it("indexes timeline event filters with stable cursors", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const indexes = migrations[13];

    expect(indexes?.sql).toContain("timeline_events_match_type_cursor_idx");
    expect(indexes?.sql).toContain("timeline_events_match_participant_cursor_idx");
    expect(indexes?.sql).toContain("timeline_events_match_item_cursor_idx");
  });

  it("persists normalization quality for every Match-V5 ingestion job", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const quality = migrations[14];

    expect(quality?.sql).toContain("create table riot_match.normalization_reports");
    expect(quality?.sql).toContain("create table riot_match.normalization_checks");
    expect(quality?.sql).toContain("match_normalization_reports_latest_idx");
  });

  it("indexes a stable major.minor patch identity for datasets", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const patch = migrations[15];

    expect(patch?.sql).toContain("add column game_patch text generated always");
    expect(patch?.sql).toContain("matches_patch_creation_cursor_idx");
  });

  it("keeps tenant isolation and foreign-key indexes in the foundation migration", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const [migration, optimization] = await discoverMigrationFiles(directory);

    expect(migration?.sql).toContain("enable row level security");
    expect(migration?.sql).toContain("force row level security");
    expect(migration?.sql).toContain("players_team_id_idx");
    expect(migration?.sql).toContain("player_accounts_player_id_idx");
    expect(optimization?.sql).toContain("teams_tenant_cursor_idx");
    expect(optimization?.sql).toContain("(select app_private.current_organization_id())");
  });

  it("leases resumable ingestion work and persists deduplicated freshness alerts", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const orchestration = migrations.find((migration) => migration.name.includes("ingestion_orchestration"));

    expect(orchestration?.sql).toContain("match_batch_resumable_idx");
    expect(orchestration?.sql).toContain("create table riot_static.ingestion_schedules");
    expect(orchestration?.sql).toContain("create table riot_static.freshness_alerts");
    expect(orchestration?.sql).toContain("unique (dedupe_key)");
  });

  it("stores immutable content-addressed agent reports behind tenant RLS", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const agents = migrations.find((migration) => migration.name.includes("agent_reports"));

    expect(agents?.sql).toContain("create table app.agent_runs");
    expect(agents?.sql).toContain("prompt_sha256");
    expect(agents?.sql).toContain("input_sha256");
    expect(agents?.sql).toContain("force row level security");
    expect(agents?.sql).not.toContain("puuid");
  });

  it("gates curated matches behind reviewed tenant sources", async () => {
    const directory = new URL("../../migrations/", import.meta.url);
    const migrations = await discoverMigrationFiles(directory);
    const ingestion = migrations.find((migration) => migration.name.includes("tenant_match_ingestion"));

    expect(ingestion?.sql).toContain("create table app.data_sources");
    expect(ingestion?.sql).toContain("create table app.match_ingestion_requests");
    expect(ingestion?.sql).toContain("create table app.organization_matches");
    expect(ingestion?.sql).toContain("force row level security");
    expect(ingestion?.sql).toContain("status <> 'active'");
    expect(ingestion?.sql).toContain("attempt_count between 0 and 10");
  });

  it("discovers bounded Match-V5 history only for verified roster accounts", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const discovery = migrations.find((migration) => migration.name.includes("riot_match_discovery"));

    expect(discovery?.sql).toContain("create table app.riot_match_discovery_jobs");
    expect(discovery?.sql).toContain("verified_roster_accounts_v1");
    expect(discovery?.sql).toContain("accounts.status = 'verified'");
    expect(discovery?.sql).toContain("accounts.source_type in ('organization', 'player_confirmed')");
    expect(discovery?.sql).not.toContain("puuid text");
  });

  it("catalogs every official patch registry entry with leased refresh", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const registry = migrations.find((migration) => migration.name.includes("patch_intelligence"));

    expect(registry?.sql).toContain("create table riot_static.patch_registry_entries");
    expect(registry?.sql).toContain("create table riot_static.patch_registry_syncs");
    expect(registry?.sql).toContain("create table riot_static.patch_registry_schedules");
    expect(registry?.sql).toContain("version_family in ('semantic', 'legacy')");
    expect(registry?.sql).toContain("lease_expires_at");
  });

  it("separates the shared esports catalog from tenant club selection", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const catalog = migrations.find((migration) => migration.name.includes("esports_reference_catalog"));

    expect(catalog?.sql).toContain("create schema esports_reference");
    expect(catalog?.sql).toContain("create table esports_reference.roster_memberships");
    expect(catalog?.sql).toContain("create table app.organization_club_links");
    expect(catalog?.sql).toContain("force row level security");
    expect(catalog?.sql).not.toContain("api_token");
  });

  it("queues tenant club discovery without exposing provider credentials", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const discovery = migrations.find((migration) => migration.name.includes("club_discovery_queue"));

    expect(discovery?.sql).toContain("create table app.club_discovery_requests");
    expect(discovery?.sql).toContain("club_discovery_active_query_key");
    expect(discovery?.sql).toContain("force row level security");
    expect(discovery?.sql).toContain("lease_expires_at");
    expect(discovery?.sql).not.toContain("api_token");
  });

  it("persists resumable global esports catalog synchronization", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const catalog = migrations.find((migration) => migration.name.includes("esports_team_catalog"));

    expect(catalog?.sql).toContain("add column catalog_region");
    expect(catalog?.sql).toContain("create table esports_reference.catalog_schedules");
    expect(catalog?.sql).toContain("lease_expires_at");
    expect(catalog?.sql).not.toContain("api_token");
  });

  it("separates professional fixtures from live draft feed capabilities", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const matches = migrations.find((migration) => migration.name.includes("esports_match_catalog"));

    expect(matches?.sql).toContain("create table esports_reference.matches");
    expect(matches?.sql).toContain("create table esports_reference.match_teams");
    expect(matches?.sql).toContain("draft_feed_capability");
    expect(matches?.sql).toContain("ordered_actions");
    expect(matches?.sql).not.toContain("api_token");
  });

  it("stores free professional history with ordered draft provenance", async () => {
    const migrations = await discoverMigrationFiles(new URL("../../migrations/", import.meta.url));
    const openData = migrations.find((migration) => migration.name.includes("open_esports_intelligence"));

    expect(openData?.sql).toContain("create table esports_reference.open_dataset_schedules");
    expect(openData?.sql).toContain("create table esports_reference.pro_games");
    expect(openData?.sql).toContain("create table esports_reference.pro_game_players");
    expect(openData?.sql).toContain("create table esports_reference.pro_game_draft_actions");
    expect(openData?.sql).toContain("'oracles_elixir'");
    expect(openData?.sql).toContain("'skip'");
    expect(openData?.sql).not.toContain("api_token");
  });
});
