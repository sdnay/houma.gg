from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, cast
from urllib.parse import quote

import httpx
from pydantic import ValidationError

from lol_ingest.riot_match_models import (
    MatchDocument,
    MatchDocumentType,
    RegionalRoute,
    RiotMatchSnapshot,
    RiotSourceDocument,
    TimelineDocument,
    validate_match_identity,
)

RETRYABLE_STATUS_CODES = frozenset({429, 500, 502, 503, 504})
MAX_DOCUMENT_BYTES = 20 * 1024 * 1024
PLATFORM_ROUTES = frozenset(
    {
        "br1",
        "eun1",
        "euw1",
        "jp1",
        "kr",
        "la1",
        "la2",
        "me1",
        "na1",
        "oc1",
        "ph2",
        "ru",
        "sg2",
        "th2",
        "tr1",
        "tw2",
        "vn2",
    }
)
REGIONAL_ROUTES = frozenset({"americas", "asia", "europe", "sea"})


@dataclass(frozen=True, slots=True)
class RiotAccountIdentity:
    puuid: str
    game_name: str
    tag_line: str


class RiotApiError(RuntimeError):
    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code


class RiotApiValidationError(ValueError):
    """Raised when a Riot Match-V5 response violates the local source contract."""


class RiotApiClient:
    def __init__(
        self,
        *,
        api_key: str,
        timeout_seconds: float = 20,
        max_attempts: int = 3,
        client: httpx.Client | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        if not api_key.strip():
            raise ValueError("Riot API key cannot be empty")
        if max_attempts < 1:
            raise ValueError("max_attempts must be positive")

        self._api_key = api_key
        self._max_attempts = max_attempts
        self._sleep = sleep
        self._clock = clock
        self._owns_client = client is None
        self._client = client or httpx.Client(
            timeout=timeout_seconds,
            follow_redirects=False,
            headers={
                "Accept": "application/json",
                "User-Agent": "lol-intelligence-match-ingest/0.1",
            },
        )

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def __enter__(self) -> RiotApiClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def fetch_match_snapshot(
        self,
        *,
        regional_route: RegionalRoute,
        match_id: str,
    ) -> RiotMatchSnapshot:
        try:
            validate_match_identity(regional_route, match_id)
        except ValueError as error:
            raise RiotApiValidationError(str(error)) from error

        base_url = f"https://{regional_route}.api.riotgames.com"
        match_document = self._fetch_document(
            document_type="match",
            url=f"{base_url}/lol/match/v5/matches/{match_id}",
        )
        timeline_document = self._fetch_document(
            document_type="timeline",
            url=f"{base_url}/lol/match/v5/matches/{match_id}/timeline",
        )
        try:
            match = MatchDocument.model_validate(match_document.payload)
            timeline = TimelineDocument.model_validate(timeline_document.payload)
        except ValidationError as error:
            details = [
                {
                    "location": ".".join(str(part) for part in issue["loc"]),
                    "type": issue["type"],
                    "message": issue["msg"],
                }
                for issue in error.errors(include_url=False, include_input=False)[:5]
            ]
            raise RiotApiValidationError(
                f"Match-V5 response validation failed: {details}"
            ) from error

        if match.metadata.match_id != match_id or timeline.metadata.match_id != match_id:
            raise RiotApiValidationError("Match-V5 response id does not match the requested match")

        return RiotMatchSnapshot(
            regional_route=regional_route,
            match_id=match_id,
            match=match,
            timeline=timeline,
            documents=(match_document, timeline_document),
        )

    def verify_api_key(self, *, platform_route: str = "euw1") -> str:
        normalized_route = platform_route.strip().lower()
        if normalized_route not in PLATFORM_ROUTES:
            raise ValueError(f"Unsupported Riot platform route: {platform_route}")

        response = self._get(
            f"https://{normalized_route}.api.riotgames.com/lol/status/v4/platform-data"
        )
        if response.status_code != 200:
            raise _response_error(response.status_code)
        try:
            payload: Any = response.json()
        except ValueError as error:
            raise RiotApiValidationError("Riot platform status is not valid JSON") from error
        if not isinstance(payload, dict) or not isinstance(payload.get("id"), str):
            raise RiotApiValidationError("Riot platform status has an invalid contract")
        return cast("str", payload["id"])

    def resolve_account(
        self,
        *,
        regional_route: RegionalRoute,
        game_name: str,
        tag_line: str,
    ) -> RiotAccountIdentity:
        if regional_route not in REGIONAL_ROUTES:
            raise ValueError(f"Unsupported Riot regional route: {regional_route}")
        normalized_game_name = game_name.strip()
        normalized_tag_line = tag_line.strip()
        if not normalized_game_name or len(normalized_game_name) > 80:
            raise ValueError("Riot game name must contain between 1 and 80 characters")
        if not normalized_tag_line or len(normalized_tag_line) > 16:
            raise ValueError("Riot tag line must contain between 1 and 16 characters")

        response = self._get(
            f"https://{regional_route}.api.riotgames.com/riot/account/v1/accounts/by-riot-id/"
            f"{quote(normalized_game_name, safe='')}/{quote(normalized_tag_line, safe='')}"
        )
        if response.status_code != 200:
            raise _response_error(
                response.status_code,
                not_found_code="RIOT_ACCOUNT_NOT_FOUND",
                not_found_message="Riot account was not found",
            )
        try:
            payload: Any = response.json()
        except ValueError as error:
            raise RiotApiValidationError("Riot Account-V1 response is not valid JSON") from error
        if not isinstance(payload, dict):
            raise RiotApiValidationError("Riot Account-V1 response must be a JSON object")
        puuid = payload.get("puuid")
        canonical_game_name = payload.get("gameName")
        canonical_tag_line = payload.get("tagLine")
        if (
            not isinstance(puuid, str)
            or not 32 <= len(puuid) <= 128
            or not isinstance(canonical_game_name, str)
            or not canonical_game_name
            or not isinstance(canonical_tag_line, str)
            or not canonical_tag_line
        ):
            raise RiotApiValidationError("Riot Account-V1 response has an invalid contract")
        return RiotAccountIdentity(
            puuid=puuid,
            game_name=canonical_game_name,
            tag_line=canonical_tag_line,
        )

    def list_match_ids(
        self,
        *,
        regional_route: RegionalRoute,
        puuid: str,
        start_time: int,
        count: int,
    ) -> tuple[str, ...]:
        if regional_route not in REGIONAL_ROUTES:
            raise ValueError(f"Unsupported Riot regional route: {regional_route}")
        normalized_puuid = puuid.strip()
        if not 32 <= len(normalized_puuid) <= 128:
            raise ValueError("Riot PUUID must contain between 32 and 128 characters")
        if start_time < 0:
            raise ValueError("Match discovery start_time cannot be negative")
        if count < 1 or count > 100:
            raise ValueError("Match discovery count must be between 1 and 100")

        response = self._get(
            f"https://{regional_route}.api.riotgames.com/lol/match/v5/matches/by-puuid/"
            f"{quote(normalized_puuid, safe='')}/ids?startTime={start_time}&start=0&count={count}"
        )
        if response.status_code != 200:
            raise _response_error(response.status_code)
        try:
            payload: Any = response.json()
        except ValueError as error:
            raise RiotApiValidationError("Riot Match-V5 ID list is not valid JSON") from error
        if not isinstance(payload, list) or not all(isinstance(item, str) for item in payload):
            raise RiotApiValidationError("Riot Match-V5 ID list has an invalid contract")
        match_ids = tuple(cast("list[str]", payload))
        if len(match_ids) > count or len(set(match_ids)) != len(match_ids):
            raise RiotApiValidationError("Riot Match-V5 ID list violates the bounded contract")
        try:
            for match_id in match_ids:
                validate_match_identity(regional_route, match_id)
        except ValueError as error:
            raise RiotApiValidationError(
                "Riot Match-V5 ID list contains an invalid match"
            ) from error
        return match_ids

    def _fetch_document(
        self,
        *,
        document_type: MatchDocumentType,
        url: str,
    ) -> RiotSourceDocument:
        response = self._get(url)
        if response.status_code != 200:
            raise _response_error(response.status_code)

        content = response.content
        if not content or len(content) > MAX_DOCUMENT_BYTES:
            raise RiotApiValidationError(f"Riot {document_type} document has an invalid byte size")
        try:
            payload: Any = response.json()
        except ValueError as error:
            raise RiotApiValidationError(
                f"Riot {document_type} document is not valid JSON"
            ) from error
        if not isinstance(payload, dict):
            raise RiotApiValidationError(f"Riot {document_type} document must be a JSON object")

        return RiotSourceDocument(
            document_type=document_type,
            source_url=url,
            content=content,
            payload=cast("dict[str, Any]", payload),
            fetched_at=self._clock(),
        )

    def _get(self, url: str) -> httpx.Response:
        response: httpx.Response | None = None
        for attempt in range(1, self._max_attempts + 1):
            try:
                response = self._client.get(url, headers={"X-Riot-Token": self._api_key})
            except httpx.TransportError:
                if attempt == self._max_attempts:
                    raise
                self._sleep(float(2 ** (attempt - 1)))
                continue

            if response.status_code not in RETRYABLE_STATUS_CODES:
                break
            if attempt == self._max_attempts:
                break

            retry_after = response.headers.get("Retry-After")
            try:
                delay = float(retry_after) if retry_after is not None else 2 ** (attempt - 1)
            except ValueError:
                delay = float(2 ** (attempt - 1))
            self._sleep(min(max(delay, 0.0), 120.0))

        if response is None:
            raise RuntimeError("Riot API request completed without a response")
        return response


def _response_error(
    status_code: int,
    *,
    not_found_code: str = "RIOT_MATCH_NOT_FOUND",
    not_found_message: str = "Riot match was not found",
) -> RiotApiError:
    if status_code in (401, 403):
        return RiotApiError(
            status_code,
            "RIOT_API_AUTHENTICATION_FAILED",
            "Riot API authentication failed",
        )
    if status_code == 404:
        return RiotApiError(status_code, not_found_code, not_found_message)
    if status_code == 429:
        return RiotApiError(
            status_code,
            "RIOT_API_RATE_LIMITED",
            "Riot API rate limit was exceeded",
        )
    if status_code >= 500:
        return RiotApiError(
            status_code,
            "RIOT_API_UNAVAILABLE",
            "Riot API is temporarily unavailable",
        )
    return RiotApiError(status_code, "RIOT_API_REQUEST_FAILED", "Riot API rejected the request")
