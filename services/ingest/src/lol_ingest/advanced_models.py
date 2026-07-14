from __future__ import annotations

import importlib
from dataclasses import dataclass
from typing import Any, Literal

AdvancedArchitecture = Literal["sequence_transformer", "champion_gnn"]


@dataclass(frozen=True, slots=True)
class AdvancedModelSpec:
    family: AdvancedArchitecture
    algorithm_version: str
    prediction_targets: tuple[str, ...]
    required_inputs: tuple[str, ...]
    maximum_sequence_length: int | None
    research_source: str


ADVANCED_MODEL_SPECS: tuple[AdvancedModelSpec, ...] = (
    AdvancedModelSpec(
        family="sequence_transformer",
        algorithm_version="draft-sequence-transformer-v1",
        prediction_targets=("next_action_logits", "blue_win_logit"),
        required_inputs=(
            "ordered_manual_draft_actions",
            "first_pick_side",
            "patch",
            "champion_role",
        ),
        maximum_sequence_length=20,
        research_source="https://proceedings.neurips.cc/paper/7181-attention-is-all-you-need",
    ),
    AdvancedModelSpec(
        family="champion_gnn",
        algorithm_version="champion-composition-gcn-v1",
        prediction_targets=("blue_win_logit",),
        required_inputs=("champion_role_graph", "signed_complete_composition", "patch"),
        maximum_sequence_length=None,
        research_source="https://arxiv.org/abs/1609.02907",
    ),
)


def build_sequence_transformer(
    *,
    champion_count: int,
    role_count: int = 6,
    model_dimension: int = 128,
    attention_heads: int = 8,
    layers: int = 4,
) -> Any:
    torch, nn = _torch_runtime()
    if champion_count <= 1 or model_dimension % attention_heads:
        raise ValueError("Transformer vocabulary or attention dimensions are invalid")

    class DraftSequenceTransformer(nn.Module):  # type: ignore[misc, name-defined]
        def __init__(self) -> None:
            super().__init__()
            self.champion = nn.Embedding(champion_count + 2, model_dimension, padding_idx=0)
            self.side = nn.Embedding(3, model_dimension)
            self.action = nn.Embedding(3, model_dimension)
            self.role = nn.Embedding(role_count, model_dimension)
            self.position = nn.Embedding(20, model_dimension)
            encoder_layer = nn.TransformerEncoderLayer(
                d_model=model_dimension,
                nhead=attention_heads,
                dim_feedforward=model_dimension * 4,
                dropout=0.1,
                activation="gelu",
                batch_first=True,
                norm_first=True,
            )
            self.encoder = nn.TransformerEncoder(encoder_layer, num_layers=layers)
            self.policy_head = nn.Linear(model_dimension, champion_count)
            self.outcome_head = nn.Linear(model_dimension, 1)

        def forward(
            self,
            champion_ids: Any,
            side_ids: Any,
            action_ids: Any,
            role_ids: Any,
            padding_mask: Any,
        ) -> dict[str, Any]:
            positions = torch.arange(champion_ids.shape[1], device=champion_ids.device)
            encoded = self.encoder(
                self.champion(champion_ids)
                + self.side(side_ids)
                + self.action(action_ids)
                + self.role(role_ids)
                + self.position(positions),
                src_key_padding_mask=padding_mask,
            )
            lengths = (~padding_mask).sum(dim=1).clamp(min=1) - 1
            pooled = encoded[torch.arange(encoded.shape[0], device=encoded.device), lengths]
            return {
                "next_action_logits": self.policy_head(pooled),
                "blue_win_logit": self.outcome_head(pooled).squeeze(-1),
            }

    return DraftSequenceTransformer()


def build_champion_gcn(
    *,
    node_count: int,
    model_dimension: int = 96,
    layers: int = 2,
) -> Any:
    torch, nn = _torch_runtime()
    if node_count <= 1 or layers < 1:
        raise ValueError("GCN node count and layers are invalid")

    class ChampionCompositionGcn(nn.Module):  # type: ignore[misc, name-defined]
        def __init__(self) -> None:
            super().__init__()
            self.node_embeddings = nn.Parameter(torch.empty(node_count, model_dimension))
            nn.init.xavier_uniform_(self.node_embeddings)
            self.layers = nn.ModuleList(
                nn.Linear(model_dimension, model_dimension) for _ in range(layers)
            )
            self.outcome_head = nn.Sequential(
                nn.Linear(model_dimension, model_dimension),
                nn.GELU(),
                nn.Dropout(0.1),
                nn.Linear(model_dimension, 1),
            )

        def forward(self, normalized_adjacency: Any, signed_compositions: Any) -> Any:
            nodes = self.node_embeddings
            for layer in self.layers:
                nodes = torch.nn.functional.gelu(layer(normalized_adjacency @ nodes))
            composition = signed_compositions @ nodes
            return self.outcome_head(composition).squeeze(-1)

    return ChampionCompositionGcn()


def _torch_runtime() -> tuple[Any, Any]:
    try:
        torch = importlib.import_module("torch")
        nn = importlib.import_module("torch.nn")
    except ImportError as error:
        raise RuntimeError(
            "Advanced neural candidates require the optional research dependency group"
        ) from error
    return torch, nn
