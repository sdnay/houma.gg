from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from hashlib import sha256
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

DocumentType = Literal["versions", "champions", "items"]


class DataDragonImage(BaseModel):
    model_config = ConfigDict(extra="allow")

    full: str = Field(min_length=1, max_length=255)


class ChampionRecord(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str = Field(min_length=1, max_length=80)
    key: str = Field(pattern=r"^[0-9]+$")
    name: str = Field(min_length=1, max_length=120)
    title: str = Field(max_length=200)
    blurb: str
    tags: list[str] = Field(default_factory=list)
    partype: str
    info: dict[str, int | float]
    image: DataDragonImage
    stats: dict[str, int | float]

    @property
    def champion_id(self) -> int:
        return int(self.key)


class ChampionCatalog(BaseModel):
    model_config = ConfigDict(extra="allow")

    type: str
    format: str
    version: str
    data: dict[str, ChampionRecord]

    @model_validator(mode="after")
    def validate_catalog_keys(self) -> ChampionCatalog:
        mismatches = [key for key, record in self.data.items() if key != record.id]
        if mismatches:
            raise ValueError(f"Champion catalog keys do not match record ids: {mismatches[:3]}")
        return self


class ItemGold(BaseModel):
    model_config = ConfigDict(extra="allow")

    base: int = Field(default=0, ge=0)
    purchasable: bool = False
    total: int = Field(default=0, ge=0)
    sell: int = Field(default=0, ge=0)


class ItemRecord(BaseModel):
    model_config = ConfigDict(extra="allow", populate_by_name=True)

    name: str = Field(max_length=200)
    description: str = ""
    plaintext: str = ""
    image: DataDragonImage
    gold: ItemGold = Field(default_factory=ItemGold)
    tags: list[str] = Field(default_factory=list)
    maps: dict[str, bool] = Field(default_factory=dict)
    stats: dict[str, int | float] = Field(default_factory=dict)
    from_ids: list[str] = Field(default_factory=list, alias="from")
    into_ids: list[str] = Field(default_factory=list, alias="into")

    @property
    def parsed_from_item_ids(self) -> list[int]:
        return _parse_item_ids(self.from_ids)

    @property
    def parsed_into_item_ids(self) -> list[int]:
        return _parse_item_ids(self.into_ids)


class ItemCatalog(BaseModel):
    model_config = ConfigDict(extra="allow")

    type: str
    version: str
    data: dict[str, ItemRecord]

    @model_validator(mode="after")
    def validate_item_keys(self) -> ItemCatalog:
        invalid = [key for key in self.data if not key.isdigit() or int(key) <= 0]
        if invalid:
            raise ValueError(f"Item catalog contains invalid ids: {invalid[:3]}")
        return self


@dataclass(frozen=True, slots=True)
class SourceDocument:
    document_type: DocumentType
    source_url: str
    content: bytes
    payload: list[Any] | dict[str, Any]
    fetched_at: datetime

    @property
    def checksum(self) -> str:
        return sha256(self.content).hexdigest()

    @property
    def byte_size(self) -> int:
        return len(self.content)


@dataclass(frozen=True, slots=True)
class DataDragonSnapshot:
    version: str
    locale: str
    versions: tuple[str, ...]
    champions: tuple[ChampionRecord, ...]
    items: tuple[tuple[int, ItemRecord], ...]
    documents: tuple[SourceDocument, ...]
    discovered_at: datetime


@dataclass(frozen=True, slots=True)
class DataDragonVersionsRegistry:
    versions: tuple[str, ...]
    document: SourceDocument


def _parse_item_ids(values: list[str]) -> list[int]:
    parsed = [int(value) for value in values if value.isdigit() and int(value) > 0]
    return sorted(set(parsed))
