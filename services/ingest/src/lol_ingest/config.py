from pathlib import Path

from pydantic import AnyHttpUrl, Field, PostgresDsn, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class IngestSettings(BaseSettings):
    model_config = SettingsConfigDict(extra="ignore")

    ingest_database_url: PostgresDsn | None = None
    data_dragon_base_url: AnyHttpUrl = AnyHttpUrl(
        "https://ddragon.leagueoflegends.com"
    )
    data_dragon_http_timeout_seconds: float = Field(default=20, gt=0, le=120)
    data_manifest_directory: Path = Path("../../artifacts/manifests")
    dataset_output_directory: Path = Path("../../artifacts/datasets")
    riot_api_key: SecretStr | None = None
    riot_api_http_timeout_seconds: float = Field(default=20, gt=0, le=120)
    pandascore_api_token: SecretStr | None = None
    pandascore_api_base_url: AnyHttpUrl = AnyHttpUrl("https://api.pandascore.co")
    esports_api_http_timeout_seconds: float = Field(default=20, gt=0, le=120)
    platform_automation_interval_seconds: int = Field(default=10, ge=5, le=3600)
    organization_ingestion_max_jobs: int = Field(default=25, ge=1, le=100)
    riot_account_resolution_max_jobs: int = Field(default=10, ge=1, le=100)
    riot_match_discovery_max_accounts: int = Field(default=5, ge=1, le=25)
    riot_match_discovery_count: int = Field(default=20, ge=1, le=100)
    riot_match_discovery_lookback_days: int = Field(default=30, ge=1, le=365)
    riot_match_discovery_refresh_seconds: int = Field(default=21600, ge=900, le=604800)
    aram_corpus_refresh_max_windows: int = Field(default=4, ge=1, le=20)
    esports_discovery_max_jobs: int = Field(default=5, ge=1, le=25)
    esports_roster_refresh_seconds: int = Field(default=21600, ge=300, le=604800)
    esports_catalog_refresh_seconds: int = Field(default=86400, ge=300, le=604800)
    oracle_elixir_public_folder_id: str = "1gLSw0RLjBbtaNy0dgnGQDAZOHIgCe-HH"
    open_esports_refresh_seconds: int = Field(default=21600, ge=1800, le=604800)
    pro_account_registry_url: AnyHttpUrl | None = None
    leaguepedia_api_url: AnyHttpUrl = AnyHttpUrl("https://lol.fandom.com/api.php")
    pro_account_registry_refresh_seconds: int = Field(default=21600, ge=900, le=604800)

    @property
    def database_url(self) -> str:
        if self.ingest_database_url is None:
            raise ValueError("INGEST_DATABASE_URL is required unless --manifest-only is used")
        return str(self.ingest_database_url)

    @property
    def riot_api_key_value(self) -> str:
        if self.riot_api_key is None:
            raise ValueError("RIOT_API_KEY is required for Riot API ingestion")
        return self.riot_api_key.get_secret_value()

    @property
    def pandascore_api_token_value(self) -> str:
        if self.pandascore_api_token is None:
            raise ValueError("PANDASCORE_API_TOKEN is required for esports catalog sync")
        return self.pandascore_api_token.get_secret_value()
