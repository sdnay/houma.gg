from __future__ import annotations

import re
import socket
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from lol_ingest.aram_corpus import AramCorpusRefreshService
from lol_ingest.automatic_analytics import AutomaticAnalyticsRefreshService
from lol_ingest.club_discovery import ClubDiscoveryRepository, run_club_discovery
from lol_ingest.config import IngestSettings
from lol_ingest.data_dragon import DataDragonClient
from lol_ingest.esports_catalog import EsportsCatalogRepository
from lol_ingest.esports_matches import EsportsMatchRepository
from lol_ingest.esports_provider import PandaScoreClient
from lol_ingest.open_esports import (
    OpenEsportsRepository,
    OracleElixirClient,
    OracleElixirParser,
)
from lol_ingest.organization_ingestion import (
    OrganizationIngestionRepository,
    run_organization_ingestion,
)
from lol_ingest.patch_registry import PatchRegistryRepository, run_patch_registry_sync
from lol_ingest.pro_account_registry import (
    LeaguepediaProAccountClient,
    ProAccountRegistryClient,
    ProAccountRegistryRepository,
)
from lol_ingest.riot_account_resolution import (
    RiotAccountResolutionRepository,
    run_riot_account_resolution,
)
from lol_ingest.riot_api import RiotApiClient
from lol_ingest.riot_match_discovery import (
    RiotMatchDiscoveryRepository,
    run_riot_match_discovery,
)
from lol_ingest.riot_match_pipeline import RiotMatchPipeline
from lol_ingest.riot_match_repository import RiotMatchRepository
from lol_ingest.scheduler import IngestionSchedulerRepository, run_once
from lol_ingest.scheduler_cli import DataDragonFreshnessChecker


@dataclass(frozen=True, slots=True)
class AutomationStepResult:
    state: str
    processed: int = 0
    details: dict[str, object] | None = None


@dataclass(frozen=True, slots=True)
class AutomationComponentResult:
    name: str
    state: str
    processed: int
    details: dict[str, object]
    error_code: str | None = None


@dataclass(frozen=True, slots=True)
class PlatformAutomationCycle:
    started_at: datetime
    finished_at: datetime
    components: tuple[AutomationComponentResult, ...]

    @property
    def failed(self) -> bool:
        return any(component.state == "failed" for component in self.components)


AutomationStep = tuple[str, Callable[[], AutomationStepResult]]


def run_platform_cycle(steps: tuple[AutomationStep, ...]) -> PlatformAutomationCycle:
    started_at = datetime.now(UTC)
    components: list[AutomationComponentResult] = []
    for name, operation in steps:
        try:
            result = operation()
        except Exception as error:
            components.append(
                AutomationComponentResult(
                    name=name,
                    state="failed",
                    processed=0,
                    details={},
                    error_code=_error_code(name, error),
                )
            )
            continue
        components.append(
            AutomationComponentResult(
                name=name,
                state=result.state,
                processed=result.processed,
                details=result.details or {},
            )
        )
    return PlatformAutomationCycle(
        started_at=started_at,
        finished_at=datetime.now(UTC),
        components=tuple(components),
    )


class PlatformAutomationService:
    def __init__(self, settings: IngestSettings, *, worker_id: str | None = None) -> None:
        self._settings = settings
        self._worker_id = worker_id or f"platform-{socket.gethostname()}"

    def run_cycle(self) -> PlatformAutomationCycle:
        return run_platform_cycle(
            (
                ("data_dragon", self._refresh_data_dragon),
                ("patch_registry", self._refresh_patch_registry),
                ("club_catalog", self._refresh_club_catalog),
                ("club_discovery", self._discover_clubs),
                ("club_rosters", self._refresh_club_rosters),
                ("pro_matches", self._refresh_pro_matches),
                ("open_esports_history", self._refresh_open_esports_history),
                ("pro_account_registry", self._refresh_pro_account_registry),
                ("riot_accounts", self._resolve_riot_accounts),
                ("riot_match_discovery", self._discover_riot_matches),
                ("riot_matches", self._ingest_riot_matches),
                ("aram_corpus", self._refresh_aram_corpus),
                ("meta_analytics", self._refresh_meta_analytics),
            )
        )

    def _refresh_data_dragon(self) -> AutomationStepResult:
        outcome = run_once(
            IngestionSchedulerRepository(self._settings.database_url),
            DataDragonFreshnessChecker(self._settings),
        )
        if outcome.state == "failed":
            raise RuntimeError(outcome.error_code or "Data Dragon scheduler failed")
        status = outcome.freshness.report.status if outcome.freshness else None
        return AutomationStepResult(
            state=outcome.state,
            processed=1 if outcome.state == "completed" else 0,
            details={"freshness": status} if status else {},
        )

    def _refresh_patch_registry(self) -> AutomationStepResult:
        with DataDragonClient(
            base_url=str(self._settings.data_dragon_base_url),
            timeout_seconds=self._settings.data_dragon_http_timeout_seconds,
        ) as source:
            outcome = run_patch_registry_sync(
                PatchRegistryRepository(
                    self._settings.database_url,
                    worker_id=f"{self._worker_id}-patch-registry",
                ),
                source,
            )
        if outcome.state == "failed":
            raise RuntimeError(outcome.error_code or "Patch registry sync failed")
        result = outcome.result
        return AutomationStepResult(
            state=outcome.state,
            processed=result.version_count if result else 0,
            details={
                "semanticVersions": result.semantic_version_count,
                "legacyVersions": result.legacy_version_count,
                "registrySha256": result.registry_sha256,
            } if result else {},
        )

    def _refresh_club_catalog(self) -> AutomationStepResult:
        if self._settings.pandascore_api_token is None:
            return AutomationStepResult(state="unconfigured")
        repository = EsportsCatalogRepository(self._settings.database_url)
        claim = repository.claim_due_catalog_page(
            worker_id=f"{self._worker_id}-club-catalog",
        )
        if claim is None:
            return AutomationStepResult(state="idle")
        try:
            with self._pandascore_client() as provider:
                page = provider.list_teams(page=claim.page, per_page=claim.page_size)
            completed = 0
            failed = 0
            for team in page.teams:
                try:
                    repository.sync_team(team)
                except Exception:
                    failed += 1
                    continue
                completed += 1
            repository.complete_catalog_page(
                claim,
                next_page=page.next_page,
                refresh_seconds=self._settings.esports_catalog_refresh_seconds,
            )
        except Exception as error:
            repository.fail_catalog_page(claim, _error_code("club_catalog", error))
            raise
        return AutomationStepResult(
            state="partial" if failed else "completed",
            processed=len(page.teams),
            details={
                "page": page.page,
                "total": page.total,
                "nextPage": page.next_page,
                "completed": completed,
                "failed": failed,
            },
        )

    def _discover_clubs(self) -> AutomationStepResult:
        if self._settings.pandascore_api_token is None:
            return AutomationStepResult(state="unconfigured")
        with self._pandascore_client() as provider:
            summary = run_club_discovery(
                ClubDiscoveryRepository(
                    self._settings.database_url,
                    worker_id=f"{self._worker_id}-club-discovery",
                ),
                provider,
                EsportsCatalogRepository(self._settings.database_url),
                max_jobs=self._settings.esports_discovery_max_jobs,
            )
        return AutomationStepResult(
            state="partial" if summary.failed else ("completed" if summary.processed else "idle"),
            processed=summary.processed,
            details={
                "completed": summary.completed,
                "failed": summary.failed,
                "discoveredTeams": summary.discovered_teams,
            },
        )

    def _refresh_club_rosters(self) -> AutomationStepResult:
        if self._settings.pandascore_api_token is None:
            return AutomationStepResult(state="unconfigured")
        repository = EsportsCatalogRepository(self._settings.database_url)
        identifiers = repository.list_due_linked_team_identifiers(
            stale_before=datetime.now(UTC)
            - timedelta(seconds=self._settings.esports_roster_refresh_seconds),
        )
        completed = 0
        failed = 0
        with self._pandascore_client() as provider:
            for identifier in identifiers:
                try:
                    repository.sync_team(provider.fetch_team(identifier))
                except Exception:
                    failed += 1
                    continue
                completed += 1
        return AutomationStepResult(
            state="partial" if failed else ("completed" if identifiers else "idle"),
            processed=len(identifiers),
            details={"completed": completed, "failed": failed},
        )

    def _refresh_pro_matches(self) -> AutomationStepResult:
        if self._settings.pandascore_api_token is None:
            return AutomationStepResult(state="unconfigured")
        repository = EsportsMatchRepository(self._settings.database_url)
        claim = repository.claim_due_page(
            worker_id=f"{self._worker_id}-pro-matches",
        )
        if claim is None:
            return AutomationStepResult(state="idle")
        try:
            with self._pandascore_client() as provider:
                page = provider.list_matches(
                    claim.scope,
                    page=claim.page,
                    per_page=claim.page_size,
                )
            result = repository.sync_page(page)
            repository.complete_page(claim, next_page=page.next_page)
        except Exception as error:
            repository.fail_page(claim, _error_code("pro_matches", error))
            raise
        return AutomationStepResult(
            state="completed",
            processed=result.match_count,
            details={
                "scope": claim.scope,
                "page": page.page,
                "total": page.total,
                "nextPage": page.next_page,
                "teams": result.team_count,
            },
        )

    def _ingest_riot_matches(self) -> AutomationStepResult:
        if self._settings.riot_api_key is None:
            return AutomationStepResult(state="unconfigured")
        repository = OrganizationIngestionRepository(
            self._settings.database_url,
            worker_id=f"{self._worker_id}-riot-matches",
        )
        with RiotApiClient(
            api_key=self._settings.riot_api_key_value,
            timeout_seconds=self._settings.riot_api_http_timeout_seconds,
        ) as source:
            summary = run_organization_ingestion(
                repository,
                RiotMatchPipeline(
                    source=source,
                    store=RiotMatchRepository(self._settings.database_url),
                ),
                max_jobs=self._settings.organization_ingestion_max_jobs,
            )
        return AutomationStepResult(
            state="partial" if summary.failed else ("completed" if summary.processed else "idle"),
            processed=summary.processed,
            details={
                "completed": summary.completed,
                "unchanged": summary.unchanged,
                "failed": summary.failed,
            },
        )

    def _discover_riot_matches(self) -> AutomationStepResult:
        if self._settings.riot_api_key is None:
            return AutomationStepResult(state="unconfigured")
        repository = RiotMatchDiscoveryRepository(
            self._settings.database_url,
            worker_id=f"{self._worker_id}-riot-match-discovery",
        )
        with RiotApiClient(
            api_key=self._settings.riot_api_key_value,
            timeout_seconds=self._settings.riot_api_http_timeout_seconds,
        ) as source:
            summary = run_riot_match_discovery(
                repository,
                source,
                max_accounts=self._settings.riot_match_discovery_max_accounts,
                count_per_account=self._settings.riot_match_discovery_count,
                lookback_days=self._settings.riot_match_discovery_lookback_days,
                refresh_seconds=self._settings.riot_match_discovery_refresh_seconds,
            )
        return AutomationStepResult(
            state="partial" if summary.failed else (
                "completed" if summary.processed_accounts else "idle"
            ),
            processed=summary.processed_accounts,
            details={
                "discoveredMatches": summary.discovered_matches,
                "queuedMatches": summary.queued_matches,
                "failed": summary.failed,
                "stoppedOnGlobalError": summary.stopped_on_global_error,
            },
        )

    def _resolve_riot_accounts(self) -> AutomationStepResult:
        if self._settings.riot_api_key is None:
            return AutomationStepResult(state="unconfigured")
        repository = RiotAccountResolutionRepository(
            self._settings.database_url,
            worker_id=f"{self._worker_id}-riot-accounts",
        )
        with RiotApiClient(
            api_key=self._settings.riot_api_key_value,
            timeout_seconds=self._settings.riot_api_http_timeout_seconds,
        ) as source:
            summary = run_riot_account_resolution(
                repository,
                source,
                max_jobs=self._settings.riot_account_resolution_max_jobs,
            )
        return AutomationStepResult(
            state="partial" if summary.failed else ("completed" if summary.processed else "idle"),
            processed=summary.processed,
            details={
                "completed": summary.completed,
                "failed": summary.failed,
                "stoppedOnGlobalError": summary.stopped_on_global_error,
            },
        )

    def _refresh_pro_account_registry(self) -> AutomationStepResult:
        repository = ProAccountRegistryRepository(self._settings.database_url)
        linked_players = repository.list_linked_players()
        if not linked_players:
            return AutomationStepResult(state="idle")
        claim = repository.claim_due(
            worker_id=f"{self._worker_id}-pro-account-registry",
        )
        if claim is None:
            return AutomationStepResult(state="idle")
        source_url = str(
            self._settings.pro_account_registry_url or self._settings.leaguepedia_api_url
        )
        try:
            if self._settings.pro_account_registry_url is not None:
                with ProAccountRegistryClient(
                    source_url=source_url,
                    timeout_seconds=self._settings.esports_api_http_timeout_seconds,
                ) as source:
                    registry = source.fetch()
            else:
                with LeaguepediaProAccountClient(
                    api_url=source_url,
                    timeout_seconds=self._settings.esports_api_http_timeout_seconds,
                ) as source:
                    registry = source.fetch(linked_players)
            result = repository.sync(
                claim,
                registry,
                source_url=source_url,
                refresh_seconds=self._settings.pro_account_registry_refresh_seconds,
            )
        except Exception as error:
            repository.fail(claim, _error_code("pro_account_registry", error))
            raise
        return AutomationStepResult(
            state=result.state,
            processed=result.projected_account_count,
            details={
                "accounts": result.account_count,
                "projectedAccounts": result.projected_account_count,
                "conflicts": result.conflict_count,
                "unresolvedPlayers": result.unresolved_player_count,
                "sourceContentSha256": result.source_content_sha256,
            },
        )

    def _refresh_open_esports_history(self) -> AutomationStepResult:
        repository = OpenEsportsRepository(self._settings.database_url)
        year = datetime.now(UTC).year
        repository.ensure_current_year(year)
        claim = repository.claim_due(
            worker_id=f"{self._worker_id}-open-esports",
        )
        if claim is None:
            return AutomationStepResult(state="idle")
        try:
            with OracleElixirClient(
                folder_id=self._settings.oracle_elixir_public_folder_id,
                timeout_seconds=max(60, self._settings.esports_api_http_timeout_seconds),
            ) as source:
                metadata = source.discover(year)
                if repository.is_unchanged(claim, metadata):
                    result = repository.complete_unchanged(
                        claim,
                        metadata,
                        refresh_seconds=self._settings.open_esports_refresh_seconds,
                    )
                else:
                    dataset = source.download(
                        metadata,
                        self._settings.dataset_output_directory / "open-esports",
                    )
                    result = repository.import_dataset(
                        claim,
                        dataset,
                        OracleElixirParser(),
                        refresh_seconds=self._settings.open_esports_refresh_seconds,
                    )
        except Exception as error:
            repository.fail(claim, _error_code("open_esports_history", error))
            raise
        return AutomationStepResult(
            state=result.state,
            processed=result.game_count,
            details={
                "year": year,
                "games": result.game_count,
                "orderedActions": result.action_count,
                "sourceContentSha256": result.source_content_sha256,
            },
        )

    def _refresh_meta_analytics(self) -> AutomationStepResult:
        refreshes = AutomaticAnalyticsRefreshService.from_database(
            self._settings.database_url
        ).refresh_pending()
        return AutomationStepResult(
            state="completed" if refreshes else "idle",
            processed=len(refreshes),
            details={
                "sourceMatches": sum(item.source_match_count for item in refreshes),
            },
        )

    def _refresh_aram_corpus(self) -> AutomationStepResult:
        summary = AramCorpusRefreshService.from_database(
            self._settings.database_url
        ).refresh(limit=self._settings.aram_corpus_refresh_max_windows)
        created = sum(result.status == "created" for result in summary.results)
        unchanged = len(summary.results) - created
        return AutomationStepResult(
            state="completed" if created else ("unchanged" if summary.results else "idle"),
            processed=len(summary.results),
            details={
                "synchronizedMatches": summary.synchronized_matches,
                "createdWindows": created,
                "unchangedWindows": unchanged,
                "sourceMatches": sum(
                    result.source_match_count for result in summary.results
                ),
                "sourceParticipants": sum(
                    result.source_participant_count for result in summary.results
                ),
                "augmentOutcomeMetrics": False,
                "coverageSemantics": "observed_not_exhaustive",
            },
        )

    def _pandascore_client(self) -> PandaScoreClient:
        return PandaScoreClient(
            api_token=self._settings.pandascore_api_token_value,
            base_url=str(self._settings.pandascore_api_base_url),
            timeout_seconds=self._settings.esports_api_http_timeout_seconds,
        )


def _error_code(component: str, error: Exception) -> str:
    component_name = re.sub(r"[^A-Z0-9]+", "_", component.upper()).strip("_")
    error_name = re.sub(r"(?<!^)(?=[A-Z])", "_", type(error).__name__).upper()
    return f"AUTOMATION_{component_name}_{error_name}"[:80]
