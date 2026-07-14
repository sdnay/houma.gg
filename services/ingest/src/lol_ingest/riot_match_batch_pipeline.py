from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol, cast

import httpx

from lol_ingest.riot_api import RiotApiError, RiotApiValidationError
from lol_ingest.riot_match_batch_models import RiotMatchBatchManifest, RiotMatchBatchRequest
from lol_ingest.riot_match_batch_repository import (
    BatchEntryOutcome,
    BatchRunStatus,
    RiotMatchBatchCounts,
    RiotMatchBatchResumeState,
)
from lol_ingest.riot_match_models import RegionalRoute
from lol_ingest.riot_match_pipeline import (
    RiotMatchPipeline,
    RiotMatchSource,
    RiotMatchStore,
)


class RiotMatchBatchStore(Protocol):
    def start_run(self, manifest: RiotMatchBatchManifest, *, source_name: str) -> int: ...

    def record_outcome(
        self,
        run_id: int,
        ordinal: int,
        *,
        outcome: BatchEntryOutcome,
        ingestion_job_id: int | None,
        error_code: str | None,
    ) -> None: ...

    def finish_run(
        self,
        run_id: int,
        *,
        status: BatchRunStatus,
        counts: RiotMatchBatchCounts,
    ) -> None: ...

class RiotMatchBatchResumeStore(RiotMatchBatchStore, Protocol):
    def resume_run(
        self,
        run_id: int,
        manifest: RiotMatchBatchManifest,
    ) -> RiotMatchBatchResumeState: ...


@dataclass(frozen=True, slots=True)
class RiotMatchBatchEntryResult:
    ordinal: int
    regional_route: RegionalRoute
    match_id: str
    outcome: BatchEntryOutcome
    ingestion_job_id: int | None
    error_code: str | None


@dataclass(frozen=True, slots=True)
class RiotMatchBatchResult:
    run_id: int
    manifest_sha256: str
    status: BatchRunStatus
    counts: RiotMatchBatchCounts
    entries: tuple[RiotMatchBatchEntryResult, ...]


class RiotMatchBatchPipeline:
    def __init__(
        self,
        *,
        source: RiotMatchSource,
        match_repository: RiotMatchStore,
        batch_repository: RiotMatchBatchStore,
    ) -> None:
        self._match_repository = match_repository
        self._batch_repository = batch_repository
        self._match_pipeline = RiotMatchPipeline(
            source=source,
            store=match_repository,
        )

    def run(
        self,
        manifest: RiotMatchBatchManifest,
        *,
        source_name: str,
    ) -> RiotMatchBatchResult:
        run_id = self._batch_repository.start_run(manifest, source_name=source_name)
        entries = tuple(enumerate(manifest.requests, start=1))
        return self._execute(
            manifest,
            run_id=run_id,
            entries=entries,
            existing_counts=RiotMatchBatchCounts(0, 0, 0, 0),
        )

    def resume(
        self,
        manifest: RiotMatchBatchManifest,
        *,
        run_id: int,
    ) -> RiotMatchBatchResult:
        resume_repository = cast(RiotMatchBatchResumeStore, self._batch_repository)
        state = resume_repository.resume_run(run_id, manifest)
        entries = tuple(
            (ordinal, manifest.requests[ordinal - 1])
            for ordinal in state.pending_ordinals
        )
        return self._execute(
            manifest,
            run_id=run_id,
            entries=entries,
            existing_counts=state.counts,
        )

    def _execute(
        self,
        manifest: RiotMatchBatchManifest,
        *,
        run_id: int,
        entries: tuple[tuple[int, RiotMatchBatchRequest], ...],
        existing_counts: RiotMatchBatchCounts,
    ) -> RiotMatchBatchResult:
        results: list[RiotMatchBatchEntryResult] = []
        abort_code: str | None = None

        for ordinal, request in entries:
            if abort_code is not None:
                result = RiotMatchBatchEntryResult(
                    ordinal=ordinal,
                    regional_route=request.regional_route,
                    match_id=request.match_id,
                    outcome="not_attempted",
                    ingestion_job_id=None,
                    error_code=abort_code,
                )
                self._record(run_id, result)
                results.append(result)
                continue

            try:
                job_id = self._match_repository.start_job(
                    request.regional_route,
                    request.match_id,
                )
            except Exception:
                abort_code = "MATCH_JOB_START_FAILED"
                result = RiotMatchBatchEntryResult(
                    ordinal=ordinal,
                    regional_route=request.regional_route,
                    match_id=request.match_id,
                    outcome="not_attempted",
                    ingestion_job_id=None,
                    error_code=abort_code,
                )
                self._record(run_id, result)
                results.append(result)
                continue

            try:
                ingestion = self._match_pipeline.run_started(
                    job_id=job_id,
                    regional_route=request.regional_route,
                    match_id=request.match_id,
                )
            except Exception as error:
                error_code = _batch_error_code(error)
                result = RiotMatchBatchEntryResult(
                    ordinal=ordinal,
                    regional_route=request.regional_route,
                    match_id=request.match_id,
                    outcome="failed",
                    ingestion_job_id=job_id,
                    error_code=error_code,
                )
                self._record(run_id, result)
                results.append(result)
                if _must_abort(error):
                    abort_code = error_code
                continue

            result = RiotMatchBatchEntryResult(
                ordinal=ordinal,
                regional_route=request.regional_route,
                match_id=request.match_id,
                outcome=ingestion.status,
                ingestion_job_id=ingestion.job_id,
                error_code=None,
            )
            self._record(run_id, result)
            results.append(result)

        counts = _counts(results, existing_counts)
        status = _status(counts)
        self._batch_repository.finish_run(run_id, status=status, counts=counts)
        return RiotMatchBatchResult(
            run_id=run_id,
            manifest_sha256=manifest.checksum,
            status=status,
            counts=counts,
            entries=tuple(results),
        )

    def _record(self, run_id: int, result: RiotMatchBatchEntryResult) -> None:
        self._batch_repository.record_outcome(
            run_id,
            result.ordinal,
            outcome=result.outcome,
            ingestion_job_id=result.ingestion_job_id,
            error_code=result.error_code,
        )


def _batch_error_code(error: Exception) -> str:
    if isinstance(error, RiotApiError):
        return error.code
    if isinstance(error, RiotApiValidationError):
        return "RIOT_MATCH_SOURCE_INVALID"
    if isinstance(error, httpx.TransportError):
        return "RIOT_API_TRANSPORT_FAILED"
    return "MATCH_PIPELINE_FAILED"


def _must_abort(error: Exception) -> bool:
    return not isinstance(error, RiotApiError) or error.status_code != 404


def _counts(
    results: list[RiotMatchBatchEntryResult],
    existing: RiotMatchBatchCounts,
) -> RiotMatchBatchCounts:
    return RiotMatchBatchCounts(
        completed=existing.completed + sum(result.outcome == "completed" for result in results),
        unchanged=existing.unchanged + sum(result.outcome == "unchanged" for result in results),
        failed=existing.failed + sum(result.outcome == "failed" for result in results),
        not_attempted=existing.not_attempted
        + sum(result.outcome == "not_attempted" for result in results),
    )


def _status(counts: RiotMatchBatchCounts) -> BatchRunStatus:
    if counts.failed == 0 and counts.not_attempted == 0:
        return "completed"
    if counts.completed + counts.unchanged > 0:
        return "partial"
    return "failed"
