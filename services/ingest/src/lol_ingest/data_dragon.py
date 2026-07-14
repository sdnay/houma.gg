from __future__ import annotations

import re
import time
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any, cast

import httpx
from pydantic import TypeAdapter, ValidationError

from lol_ingest.models import (
    ChampionCatalog,
    DataDragonSnapshot,
    DataDragonVersionsRegistry,
    DocumentType,
    ItemCatalog,
    SourceDocument,
)

VERSION_PATTERN = re.compile(r"^[0-9]+\.[0-9]+\.[0-9]+$")
LOCALE_PATTERN = re.compile(r"^[a-z]{2}_[A-Z]{2}$")
RETRYABLE_STATUS_CODES = frozenset({429, 500, 502, 503, 504})
MAX_DOCUMENT_BYTES = 20 * 1024 * 1024


class DataDragonValidationError(ValueError):
    """Raised when Riot static data does not satisfy the ingestion contract."""


class DataDragonClient:
    def __init__(
        self,
        *,
        base_url: str,
        timeout_seconds: float = 20,
        max_attempts: int = 3,
        client: httpx.Client | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        if max_attempts < 1:
            raise ValueError("max_attempts must be positive")

        self._base_url = base_url.rstrip("/")
        self._max_attempts = max_attempts
        self._sleep = sleep
        self._clock = clock
        self._owns_client = client is None
        self._client = client or httpx.Client(
            timeout=timeout_seconds,
            follow_redirects=False,
            headers={
                "Accept": "application/json",
                "User-Agent": "lol-intelligence-data-ingest/0.1",
            },
        )

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def __enter__(self) -> DataDragonClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def fetch_snapshot(self, *, version: str, locale: str) -> DataDragonSnapshot:
        if VERSION_PATTERN.fullmatch(version) is None:
            raise DataDragonValidationError(
                "Data Dragon version must use the modern major.minor.build format"
            )
        if LOCALE_PATTERN.fullmatch(locale) is None:
            raise DataDragonValidationError("Locale must use the ll_CC format")

        registry = self.fetch_versions_registry()
        versions_document = registry.document
        versions = registry.versions
        if version not in versions:
            raise DataDragonValidationError(
                f"Data Dragon version {version} is absent from the official versions registry"
            )

        champions_document = self._fetch_document(
            document_type="champions",
            url=f"{self._base_url}/cdn/{version}/data/{locale}/champion.json",
        )
        items_document = self._fetch_document(
            document_type="items",
            url=f"{self._base_url}/cdn/{version}/data/{locale}/item.json",
        )

        try:
            champions_catalog = ChampionCatalog.model_validate(champions_document.payload)
            items_catalog = ItemCatalog.model_validate(items_document.payload)
        except ValidationError as error:
            details = [
                {
                    "location": ".".join(str(part) for part in issue["loc"]),
                    "type": issue["type"],
                    "message": issue["msg"],
                }
                for issue in error.errors(include_url=False, include_input=False)[:5]
            ]
            raise DataDragonValidationError(
                f"Data Dragon catalog validation failed: {details}"
            ) from error

        if champions_catalog.version != version or items_catalog.version != version:
            raise DataDragonValidationError(
                "Data Dragon catalog version does not match the requested version"
            )

        champions = tuple(
            sorted(champions_catalog.data.values(), key=lambda champion: champion.champion_id)
        )
        champion_ids = {champion.champion_id for champion in champions}
        if len(champion_ids) != len(champions):
            raise DataDragonValidationError("Champion numeric ids are not unique")

        items = tuple(
            sorted(
                ((int(item_id), item) for item_id, item in items_catalog.data.items()),
                key=lambda entry: entry[0],
            )
        )

        return DataDragonSnapshot(
            version=version,
            locale=locale,
            versions=versions,
            champions=champions,
            items=items,
            documents=(versions_document, champions_document, items_document),
            discovered_at=versions_document.fetched_at,
        )

    def fetch_versions_registry(self) -> DataDragonVersionsRegistry:
        document = self._fetch_document(
            document_type="versions",
            url=f"{self._base_url}/api/versions.json",
        )
        return DataDragonVersionsRegistry(
            versions=self._parse_versions(document.payload),
            document=document,
        )

    def _fetch_document(self, *, document_type: DocumentType, url: str) -> SourceDocument:
        response: httpx.Response | None = None
        for attempt in range(1, self._max_attempts + 1):
            try:
                response = self._client.get(url)
            except httpx.TransportError:
                if attempt == self._max_attempts:
                    raise
                self._sleep(float(2 ** (attempt - 1)))
                continue

            if response.status_code not in RETRYABLE_STATUS_CODES or attempt == self._max_attempts:
                break

            retry_after = response.headers.get("Retry-After")
            delay = (
                float(retry_after)
                if retry_after and retry_after.isdigit()
                else 2 ** (attempt - 1)
            )
            self._sleep(min(float(delay), 10.0))

        if response is None:
            raise RuntimeError("Data Dragon request completed without a response")

        response.raise_for_status()
        content = response.content
        if not content or len(content) > MAX_DOCUMENT_BYTES:
            raise DataDragonValidationError(
                f"Data Dragon {document_type} document has an invalid byte size"
            )

        try:
            payload: Any = response.json()
        except ValueError as error:
            raise DataDragonValidationError(
                f"Data Dragon {document_type} document is not valid JSON"
            ) from error

        if not isinstance(payload, (list, dict)):
            raise DataDragonValidationError(
                f"Data Dragon {document_type} document must be a JSON array or object"
            )

        return SourceDocument(
            document_type=document_type,
            source_url=url,
            content=content,
            payload=cast("list[Any] | dict[str, Any]", payload),
            fetched_at=self._clock(),
        )

    @staticmethod
    def _parse_versions(payload: list[Any] | dict[str, Any]) -> tuple[str, ...]:
        try:
            versions = TypeAdapter(list[str]).validate_python(payload)
        except ValidationError as error:
            raise DataDragonValidationError(
                "The official Data Dragon versions registry is invalid"
            ) from error

        if not versions or len(versions) != len(set(versions)):
            raise DataDragonValidationError(
                "The official Data Dragon versions registry is empty or contains duplicates"
            )
        return tuple(versions)
