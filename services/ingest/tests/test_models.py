import pytest
from pydantic import ValidationError

from lol_ingest.models import ChampionCatalog, ItemCatalog
from tests.factories import champion_payload, item_payload


def test_champion_catalog_rejects_mismatched_data_dragon_keys() -> None:
    payload = champion_payload("16.13.1", (266,))
    payload["data"]["WrongKey"] = payload["data"].pop("TestChampion1")

    with pytest.raises(ValidationError, match="catalog keys"):
        ChampionCatalog.model_validate(payload)


def test_item_catalog_normalizes_recipe_ids() -> None:
    catalog = ItemCatalog.model_validate(item_payload("16.13.1", (1001,)))
    item = catalog.data["1001"]

    assert item.parsed_from_item_ids == [1001]
    assert item.parsed_into_item_ids == [3001]


def test_item_catalog_preserves_unnamed_internal_records() -> None:
    payload = item_payload("16.13.1", (2008,))
    payload["data"]["2008"]["name"] = ""

    catalog = ItemCatalog.model_validate(payload)

    assert catalog.data["2008"].name == ""
