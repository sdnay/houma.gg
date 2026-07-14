from __future__ import annotations

from lol_ingest.hierarchical_outcome import (
    ChampionRoleOutcome,
    HierarchicalOutcomeModel,
)


def test_hierarchical_model_shrinks_rare_champions_toward_role() -> None:
    observations = [
        ChampionRoleOutcome("16.13", 1, "TOP", index < 60)
        for index in range(100)
    ] + [ChampionRoleOutcome("16.13", 2, "TOP", True)]

    snapshot = HierarchicalOutcomeModel(champion_prior_strength=20).fit(observations)

    rare = snapshot.champion_role_probabilities[("16.13", 2, "TOP")]
    assert 0.6 < rare < 0.7
    assert rare < 1


def test_hierarchical_model_scores_complete_drafts_and_unseen_picks() -> None:
    observations = [
        ChampionRoleOutcome("16.13", champion_id, role, champion_id <= 5)
        for champion_id, role in zip(
            range(1, 11), ["TOP", "JGL", "MID", "BOT", "SUP"] * 2, strict=True
        )
        for _ in range(20)
    ]
    model = HierarchicalOutcomeModel(champion_prior_strength=2)
    snapshot = model.fit(observations)

    probability = model.predict_complete_draft(
        snapshot,
        "16.13",
        zip(range(1, 6), ["TOP", "JGL", "MID", "BOT", "SUP"], strict=True),
        zip(range(6, 11), ["TOP", "JGL", "MID", "BOT", "SUP"], strict=True),
    )
    unseen = model.predict_complete_draft(
        snapshot,
        "16.14",
        zip(range(20, 25), ["TOP", "JGL", "MID", "BOT", "SUP"], strict=True),
        zip(range(30, 35), ["TOP", "JGL", "MID", "BOT", "SUP"], strict=True),
    )

    assert probability > 0.9
    assert 0 < unseen < 1
