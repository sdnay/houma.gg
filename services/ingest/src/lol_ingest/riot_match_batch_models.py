from __future__ import annotations

import json
from hashlib import sha256
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from lol_ingest.riot_match_models import MATCH_ID_PATTERN, RegionalRoute

MAX_BATCH_FILE_BYTES = 1024 * 1024
MAX_BATCH_REQUESTS = 1000


class RiotMatchBatchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    regional_route: RegionalRoute = Field(alias="regionalRoute")
    match_id: str = Field(alias="matchId", pattern=MATCH_ID_PATTERN)


class RiotMatchBatchManifest(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    schema_version: Literal[1] = Field(alias="schemaVersion")
    requests: list[RiotMatchBatchRequest] = Field(
        min_length=1,
        max_length=MAX_BATCH_REQUESTS,
    )

    @model_validator(mode="after")
    def validate_unique_requests(self) -> RiotMatchBatchManifest:
        identities = [
            (request.regional_route, request.match_id) for request in self.requests
        ]
        if len(set(identities)) != len(identities):
            raise ValueError("Batch requests must be unique by regional route and match id")
        return self

    @property
    def canonical_payload(self) -> dict[str, object]:
        return self.model_dump(by_alias=True, mode="json")

    @property
    def checksum(self) -> str:
        content = json.dumps(
            self.canonical_payload,
            ensure_ascii=True,
            separators=(",", ":"),
            sort_keys=True,
        ).encode()
        return sha256(content).hexdigest()


def load_batch_manifest(path: Path) -> RiotMatchBatchManifest:
    if not path.is_file():
        raise ValueError("Match batch manifest does not exist or is not a file")
    size = path.stat().st_size
    if size < 1 or size > MAX_BATCH_FILE_BYTES:
        raise ValueError("Match batch manifest has an invalid byte size")
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as error:
        raise ValueError("Match batch manifest is not valid UTF-8 JSON") from error
    return RiotMatchBatchManifest.model_validate(payload)
