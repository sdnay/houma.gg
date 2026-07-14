from __future__ import annotations

import importlib.util

import pytest

from lol_ingest.advanced_models import ADVANCED_MODEL_SPECS, build_sequence_transformer


def test_advanced_model_registry_declares_targets_inputs_and_primary_sources() -> None:
    assert {spec.family for spec in ADVANCED_MODEL_SPECS} == {
        "sequence_transformer",
        "champion_gnn",
    }
    assert all(spec.algorithm_version.endswith("-v1") for spec in ADVANCED_MODEL_SPECS)
    assert all(spec.prediction_targets for spec in ADVANCED_MODEL_SPECS)
    assert all(spec.research_source.startswith("https://") for spec in ADVANCED_MODEL_SPECS)


def test_transformer_rejects_incompatible_attention_dimensions_before_training() -> None:
    if importlib.util.find_spec("torch") is None:
        pytest.skip("Optional research runtime is not installed")

    with pytest.raises(ValueError, match="attention dimensions"):
        build_sequence_transformer(champion_count=173, model_dimension=127, attention_heads=8)
