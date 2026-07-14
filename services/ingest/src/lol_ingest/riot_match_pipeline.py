from __future__ import annotations

from typing import Protocol

import httpx

from lol_ingest.riot_api import RiotApiError, RiotApiValidationError
from lol_ingest.riot_match_models import RegionalRoute, RiotMatchSnapshot
from lol_ingest.riot_match_repository import RiotMatchIngestionResult


class RiotMatchSource(Protocol):
    def fetch_match_snapshot(
        self,
        *,
        regional_route: RegionalRoute,
        match_id: str,
    ) -> RiotMatchSnapshot: ...


class RiotMatchStore(Protocol):
    def start_job(self, regional_route: RegionalRoute, match_id: str) -> int: ...

    def fail_job(self, job_id: int, *, error_code: str, error_type: str) -> None: ...

    def ingest(
        self,
        snapshot: RiotMatchSnapshot,
        *,
        job_id: int | None = None,
    ) -> RiotMatchIngestionResult: ...


class RiotMatchPipeline:
    def __init__(self, *, source: RiotMatchSource, store: RiotMatchStore) -> None:
        self._source = source
        self._store = store

    def run(
        self,
        *,
        regional_route: RegionalRoute,
        match_id: str,
    ) -> RiotMatchIngestionResult:
        job_id = self._store.start_job(regional_route, match_id)
        return self.run_started(
            job_id=job_id,
            regional_route=regional_route,
            match_id=match_id,
        )

    def run_started(
        self,
        *,
        job_id: int,
        regional_route: RegionalRoute,
        match_id: str,
    ) -> RiotMatchIngestionResult:
        try:
            snapshot = self._source.fetch_match_snapshot(
                regional_route=regional_route,
                match_id=match_id,
            )
        except Exception as error:
            self._store.fail_job(
                job_id,
                error_code=classify_match_fetch_failure(error),
                error_type=type(error).__name__,
            )
            raise

        return self._store.ingest(snapshot, job_id=job_id)


def classify_match_fetch_failure(error: Exception) -> str:
    if isinstance(error, RiotApiError):
        return error.code
    if isinstance(error, RiotApiValidationError):
        return "RIOT_MATCH_SOURCE_INVALID"
    if isinstance(error, httpx.TransportError):
        return "RIOT_API_TRANSPORT_FAILED"
    return "RIOT_MATCH_FETCH_FAILED"
