from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, cast

from pydantic import ValidationError

from lol_ingest.advanced_evaluation import (
    AdvancedEvaluationSpec,
    AdvancedExperimentService,
    AdvancedPrediction,
    CandidateFamily,
    ServingCostMetrics,
)
from lol_ingest.config import IngestSettings


def main() -> None:
    raise SystemExit(run())


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Evaluate and register an advanced model")
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output-root", type=Path, default=Path("../../artifacts/datasets"))
    arguments = parser.parse_args(argv)
    try:
        payload = cast("dict[str, Any]", json.loads(arguments.input.read_text(encoding="utf-8")))
        if payload.get("schemaVersion") != 1:
            raise ValueError("Advanced experiment input requires schemaVersion 1")
        predictions = [AdvancedPrediction(**row) for row in payload["predictions"]]
        spec = AdvancedEvaluationSpec(
            candidate_family=cast("CandidateFamily", payload["candidateFamily"]),
            algorithm_version=str(payload["algorithmVersion"]),
            baseline_algorithm_version=str(payload["baselineAlgorithmVersion"]),
            minimum_observations=int(payload.get("minimumObservations", 500)),
        )
        result = AdvancedExperimentService(
            IngestSettings().database_url, arguments.output_root
        ).evaluate_and_persist(
            predictions,
            [float(value) for value in payload["referenceCandidateProbabilities"]],
            ServingCostMetrics(**payload["costs"]),
            spec,
            dataset_spec=payload["datasetSpec"],
            temporal_split=payload["temporalSplit"],
            source_content_sha256=str(payload["sourceContentSha256"]),
            rollback_artifact_sha256=payload.get("rollbackArtifactSha256"),
        )
    except (ValidationError, ValueError, KeyError, TypeError, json.JSONDecodeError) as error:
        _emit("advanced_experiment_rejected", level="error", error=str(error))
        return 2
    except Exception as error:
        _emit("advanced_experiment_failed", level="error", error_type=type(error).__name__)
        return 1
    _emit(
        "advanced_experiment_completed",
        level="info",
        run_id=result.run_id,
        artifact_sha256=result.artifact_sha256,
        evaluation_status=result.evaluation.status,
        promotion_decision=result.evaluation.promotion_decision,
        reason=result.evaluation.reason,
    )
    return 0


def _emit(event: str, *, level: str, **fields: Any) -> None:
    stream = sys.stderr if level == "error" else sys.stdout
    stream.write(json.dumps({"event": event, "level": level, **fields}, sort_keys=True) + "\n")
