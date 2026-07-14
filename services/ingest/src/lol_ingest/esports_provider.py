from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime
from hashlib import sha256
from typing import Literal, cast
from urllib.parse import quote

import httpx
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter

EsportsRole = Literal["TOP", "JGL", "MID", "BOT", "SUP", "SUB", "COACH"]
EsportsCatalogRegion = Literal["EMEA", "KOREA", "CHINA", "AMERICAS", "PACIFIC", "INTERNATIONAL"]
EsportsMatchStatus = Literal["not_started", "running", "finished", "canceled", "postponed"]
EsportsMatchScope = Literal["upcoming", "running"]


@dataclass(frozen=True, slots=True)
class EsportsPlayer:
    external_id: str
    slug: str
    handle: str
    first_name: str | None
    last_name: str | None
    role: EsportsRole | None
    nationality: str | None
    image_url: str | None


@dataclass(frozen=True, slots=True)
class EsportsTeam:
    provider: Literal["pandascore"]
    external_id: str
    slug: str
    name: str
    acronym: str | None
    region: str | None
    catalog_region: EsportsCatalogRegion
    image_url: str | None
    players: tuple[EsportsPlayer, ...]
    source_content_sha256: str


@dataclass(frozen=True, slots=True)
class EsportsTeamPage:
    teams: tuple[EsportsTeam, ...]
    page: int
    total: int | None
    next_page: int | None


@dataclass(frozen=True, slots=True)
class EsportsMatchTeam:
    external_id: str | None
    slug: str | None
    name: str
    acronym: str | None
    region: str | None
    catalog_region: EsportsCatalogRegion
    image_url: str | None
    score: int | None
    winner: bool


@dataclass(frozen=True, slots=True)
class EsportsMatch:
    provider: Literal["pandascore"]
    external_id: str
    slug: str
    name: str
    status: EsportsMatchStatus
    scheduled_at: datetime | None
    begin_at: datetime | None
    end_at: datetime | None
    match_type: str | None
    number_of_games: int
    league_name: str | None
    league_slug: str | None
    league_image_url: str | None
    series_name: str | None
    tournament_name: str | None
    catalog_region: EsportsCatalogRegion
    live_supported: bool
    draft_feed_capability: Literal["none", "champion_state", "ordered_actions"]
    teams: tuple[EsportsMatchTeam, ...]
    provider_updated_at: datetime | None
    source_content_sha256: str


@dataclass(frozen=True, slots=True)
class EsportsMatchPage:
    scope: EsportsMatchScope
    matches: tuple[EsportsMatch, ...]
    page: int
    total: int | None
    next_page: int | None


class _PandaScorePlayer(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: int
    slug: str
    name: str
    first_name: str | None = None
    last_name: str | None = None
    role: str | None = None
    nationality: str | None = None
    image_url: str | None = None


class _PandaScoreTeam(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: int
    slug: str
    name: str
    acronym: str | None = None
    location: str | None = None
    image_url: str | None = None
    players: list[_PandaScorePlayer] = Field(default_factory=list)


class _PandaScoreOpponent(BaseModel):
    model_config = ConfigDict(extra="ignore")

    opponent: _PandaScoreTeam | None = None


class _PandaScoreResult(BaseModel):
    model_config = ConfigDict(extra="ignore")

    team_id: int
    score: int


class _PandaScoreLeague(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str
    slug: str | None = None
    image_url: str | None = None


class _PandaScoreNamedResource(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str | None = None
    full_name: str | None = None


class _PandaScoreLive(BaseModel):
    model_config = ConfigDict(extra="ignore")

    supported: bool = False


class _PandaScoreMatch(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: int
    slug: str
    name: str
    status: str
    scheduled_at: datetime | None = None
    begin_at: datetime | None = None
    end_at: datetime | None = None
    match_type: str | None = None
    number_of_games: int = 1
    league: _PandaScoreLeague | None = None
    serie: _PandaScoreNamedResource | None = None
    tournament: _PandaScoreNamedResource | None = None
    opponents: list[_PandaScoreOpponent] = Field(default_factory=list)
    results: list[_PandaScoreResult] = Field(default_factory=list)
    winner_id: int | None = None
    live: _PandaScoreLive | None = None
    modified_at: datetime | None = None


class EsportsProviderError(RuntimeError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class PandaScoreClient:
    def __init__(
        self,
        *,
        api_token: str,
        base_url: str = "https://api.pandascore.co",
        timeout_seconds: float = 20,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        if not api_token.strip():
            raise ValueError("PandaScore API token must not be empty")
        self._client = httpx.Client(
            base_url=base_url.rstrip("/"),
            headers={
                "Accept": "application/json",
                "Authorization": f"Bearer {api_token}",
                "User-Agent": "lol-intelligence-platform/0.1",
            },
            timeout=timeout_seconds,
            transport=transport,
        )

    def __enter__(self) -> PandaScoreClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def close(self) -> None:
        self._client.close()

    def fetch_team(self, identifier: str) -> EsportsTeam:
        normalized = identifier.strip()
        if not normalized or len(normalized) > 160:
            raise ValueError("Team identifier must contain between 1 and 160 characters")
        response = self._client.get(f"/lol/teams/{quote(normalized, safe='')}")
        self._raise_response_error(response)
        try:
            response.raise_for_status()
            payload = response.json()
            team = _PandaScoreTeam.model_validate(payload)
        except (httpx.HTTPError, ValueError) as error:
            raise EsportsProviderError(
                "PANDASCORE_RESPONSE_INVALID",
                "PandaScore returned an invalid team payload",
            ) from error
        return _map_team(team, payload)

    def search_teams(self, query: str, *, limit: int = 10) -> tuple[EsportsTeam, ...]:
        normalized = query.strip()
        if len(normalized) < 2 or len(normalized) > 120:
            raise ValueError("Team search must contain between 2 and 120 characters")
        if limit < 1 or limit > 25:
            raise ValueError("Team search limit must be between 1 and 25")
        response = self._client.get(
            "/lol/teams",
            params={"search[name]": normalized, "per_page": str(limit)},
        )
        self._raise_response_error(response)
        try:
            response.raise_for_status()
            payload = response.json()
            teams = TypeAdapter(list[_PandaScoreTeam]).validate_python(payload)
        except (httpx.HTTPError, ValueError) as error:
            raise EsportsProviderError(
                "PANDASCORE_RESPONSE_INVALID",
                "PandaScore returned an invalid team search payload",
            ) from error
        return tuple(_map_team(team, source) for team, source in zip(teams, payload, strict=True))

    def list_teams(self, *, page: int = 1, per_page: int = 100) -> EsportsTeamPage:
        if page < 1:
            raise ValueError("Team catalog page must be positive")
        if per_page < 1 or per_page > 100:
            raise ValueError("Team catalog page size must be between 1 and 100")
        response = self._client.get(
            "/lol/teams",
            params={"page": str(page), "per_page": str(per_page), "sort": "name"},
        )
        self._raise_response_error(response)
        try:
            response.raise_for_status()
            payload = response.json()
            teams = TypeAdapter(list[_PandaScoreTeam]).validate_python(payload)
            total_header = response.headers.get("x-total")
            total = int(total_header) if total_header is not None else None
        except (httpx.HTTPError, TypeError, ValueError) as error:
            raise EsportsProviderError(
                "PANDASCORE_RESPONSE_INVALID",
                "PandaScore returned an invalid team catalog payload",
            ) from error
        mapped = tuple(
            _map_team(team, source) for team, source in zip(teams, payload, strict=True)
        )
        has_more = page * per_page < total if total is not None else len(mapped) == per_page
        return EsportsTeamPage(
            teams=mapped,
            page=page,
            total=total,
            next_page=page + 1 if has_more else None,
        )

    def list_matches(
        self,
        scope: EsportsMatchScope,
        *,
        page: int = 1,
        per_page: int = 100,
    ) -> EsportsMatchPage:
        if scope not in {"upcoming", "running"}:
            raise ValueError("Match catalog scope must be upcoming or running")
        if page < 1:
            raise ValueError("Match catalog page must be positive")
        if per_page < 1 or per_page > 100:
            raise ValueError("Match catalog page size must be between 1 and 100")
        response = self._client.get(
            f"/lol/matches/{scope}",
            params={"page": str(page), "per_page": str(per_page), "sort": "scheduled_at"},
        )
        self._raise_response_error(response)
        try:
            response.raise_for_status()
            payload = response.json()
            matches = TypeAdapter(list[_PandaScoreMatch]).validate_python(payload)
            total_header = response.headers.get("x-total")
            total = int(total_header) if total_header is not None else None
        except (httpx.HTTPError, TypeError, ValueError) as error:
            raise EsportsProviderError(
                "PANDASCORE_RESPONSE_INVALID",
                "PandaScore returned an invalid match catalog payload",
            ) from error
        mapped = tuple(
            _map_match(match, source) for match, source in zip(matches, payload, strict=True)
        )
        has_more = page * per_page < total if total is not None else len(mapped) == per_page
        return EsportsMatchPage(
            scope=scope,
            matches=mapped,
            page=page,
            total=total,
            next_page=page + 1 if has_more else None,
        )

    @staticmethod
    def _raise_response_error(response: httpx.Response) -> None:
        if response.status_code == 401:
            raise EsportsProviderError(
                "PANDASCORE_UNAUTHORIZED",
                "PandaScore rejected the platform credential",
            )
        if response.status_code == 403:
            raise EsportsProviderError(
                "PANDASCORE_FORBIDDEN",
                "The PandaScore plan does not allow this resource",
            )
        if response.status_code == 404:
            raise EsportsProviderError("ESPORTS_TEAM_NOT_FOUND", "The esports team was not found")
        if response.status_code == 429:
            raise EsportsProviderError("PANDASCORE_RATE_LIMITED", "PandaScore rate limit reached")
        if response.status_code >= 500:
            raise EsportsProviderError(
                "PANDASCORE_UNAVAILABLE",
                "PandaScore is temporarily unavailable",
            )


def _map_team(team: _PandaScoreTeam, payload: object) -> EsportsTeam:
    content_sha256 = sha256(
        json.dumps(payload, ensure_ascii=True, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
    return EsportsTeam(
        provider="pandascore",
        external_id=str(team.id),
        slug=team.slug,
        name=team.name,
        acronym=_clean_optional(team.acronym),
        region=_clean_optional(team.location),
        catalog_region=_catalog_region(team.location),
        image_url=_https_url(team.image_url),
        players=tuple(_map_player(player) for player in team.players),
        source_content_sha256=content_sha256,
    )


def _map_player(player: _PandaScorePlayer) -> EsportsPlayer:
    return EsportsPlayer(
        external_id=str(player.id),
        slug=player.slug,
        handle=player.name,
        first_name=_clean_optional(player.first_name),
        last_name=_clean_optional(player.last_name),
        role=_map_role(player.role),
        nationality=_country_code(player.nationality),
        image_url=_https_url(player.image_url),
    )


def _map_role(value: str | None) -> EsportsRole | None:
    if value is None:
        return None
    roles: dict[str, EsportsRole] = {
        "top": "TOP",
        "jun": "JGL",
        "jungle": "JGL",
        "mid": "MID",
        "adc": "BOT",
        "bot": "BOT",
        "sup": "SUP",
        "support": "SUP",
        "sub": "SUB",
        "coach": "COACH",
    }
    return roles.get(value.strip().lower())


def _country_code(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = value.strip().upper()
    return normalized if len(normalized) == 2 and normalized.isalpha() else None


def _clean_optional(value: str | None) -> str | None:
    normalized = value.strip() if value is not None else ""
    return normalized or None


def _https_url(value: str | None) -> str | None:
    normalized = _clean_optional(value)
    return normalized if normalized and normalized.startswith("https://") else None


def _catalog_region(value: str | None) -> EsportsCatalogRegion:
    country = _country_code(value)
    if country == "KR":
        return "KOREA"
    if country == "CN":
        return "CHINA"
    if country in {
        "US", "CA", "MX", "BR", "AR", "CL", "CO", "PE", "UY", "PY", "BO",
        "EC", "VE", "CR", "PA", "GT", "HN", "SV", "NI", "DO", "PR",
    }:
        return "AMERICAS"
    if country in {
        "JP", "AU", "NZ", "TW", "HK", "MO", "VN", "TH", "PH", "SG", "MY",
        "ID", "IN",
    }:
        return "PACIFIC"
    if country in {
        "AL", "AD", "AT", "BE", "BA", "BG", "HR", "CY", "CZ", "DK", "EE",
        "FI", "FR", "DE", "GR", "HU", "IS", "IE", "IT", "LV", "LI", "LT",
        "LU", "MT", "MD", "MC", "ME", "NL", "MK", "NO", "PL", "PT", "RO",
        "SM", "RS", "SK", "SI", "ES", "SE", "CH", "TR", "UA", "GB", "UK",
        "IL", "SA", "AE", "QA", "KW", "BH", "OM", "JO", "LB", "EG", "MA",
        "DZ", "TN", "ZA",
    }:
        return "EMEA"
    return "INTERNATIONAL"


def _map_match(match: _PandaScoreMatch, payload: object) -> EsportsMatch:
    scores = {result.team_id: result.score for result in match.results}
    teams = tuple(
        _map_match_team(item.opponent, scores, match.winner_id)
        for item in match.opponents[:2]
        if item.opponent is not None
    )
    league_identity = " ".join(
        value
        for value in (
            match.league.name if match.league else None,
            match.league.slug if match.league else None,
        )
        if value
    )
    region = _competition_region(league_identity, teams)
    content_sha256 = sha256(
        json.dumps(payload, ensure_ascii=True, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
    live_supported = match.live.supported if match.live else False
    return EsportsMatch(
        provider="pandascore",
        external_id=str(match.id),
        slug=match.slug,
        name=match.name,
        status=_match_status(match.status),
        scheduled_at=match.scheduled_at,
        begin_at=match.begin_at,
        end_at=match.end_at,
        match_type=match.match_type,
        number_of_games=max(1, min(match.number_of_games, 9)),
        league_name=match.league.name if match.league else None,
        league_slug=_clean_optional(match.league.slug) if match.league else None,
        league_image_url=_https_url(match.league.image_url) if match.league else None,
        series_name=(match.serie.full_name or match.serie.name) if match.serie else None,
        tournament_name=(
            (match.tournament.full_name or match.tournament.name)
            if match.tournament
            else None
        ),
        catalog_region=region,
        live_supported=live_supported,
        draft_feed_capability="champion_state" if live_supported else "none",
        teams=teams,
        provider_updated_at=match.modified_at,
        source_content_sha256=content_sha256,
    )


def _map_match_team(
    team: _PandaScoreTeam,
    scores: dict[int, int],
    winner_id: int | None,
) -> EsportsMatchTeam:
    return EsportsMatchTeam(
        external_id=str(team.id),
        slug=team.slug,
        name=team.name,
        acronym=_clean_optional(team.acronym),
        region=_clean_optional(team.location),
        catalog_region=_catalog_region(team.location),
        image_url=_https_url(team.image_url),
        score=scores.get(team.id),
        winner=winner_id == team.id,
    )


def _match_status(value: str) -> EsportsMatchStatus:
    normalized = value.strip().lower()
    if normalized in {"not_started", "running", "finished", "canceled", "postponed"}:
        return cast(EsportsMatchStatus, normalized)
    return "not_started"


def _competition_region(
    league_identity: str,
    teams: tuple[EsportsMatchTeam, ...],
) -> EsportsCatalogRegion:
    identity = league_identity.lower().replace("-", " ")
    if any(token in identity for token in ("lck", "korea", "challengers korea")):
        return "KOREA"
    if any(token in identity for token in ("lpl", "ldl", "china")):
        return "CHINA"
    if any(
        token in identity
        for token in ("lta", "lcs", "cblol", "latam", "north america", "americas")
    ):
        return "AMERICAS"
    if any(token in identity for token in ("lcp", "pcs", "vcs", "ljl", "oceania", "pacific")):
        return "PACIFIC"
    if any(
        token in identity
        for token in ("lec", "emea", "europe", "lfl", "prime league", "superliga", "tcl")
    ):
        return "EMEA"
    represented = {team.catalog_region for team in teams if team.catalog_region != "INTERNATIONAL"}
    return next(iter(represented)) if len(represented) == 1 else "INTERNATIONAL"
