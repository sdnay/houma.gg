export type ReadinessCheckStatus = "passed" | "warning" | "failed";

export interface ReadinessCheck {
  readonly id: string;
  readonly status: ReadinessCheckStatus;
  readonly message: string;
}

export interface LocalReadinessReport {
  readonly schemaVersion: 1;
  readonly contract: "local-readiness-v1";
  readonly status: "ready" | "local_ready" | "failed";
  readonly checkedAt: string;
  readonly checks: readonly ReadinessCheck[];
}

interface ReadinessDependencies {
  readonly fetcher?: typeof fetch;
  readonly tenantOwnerProbe?: () => Promise<boolean>;
  readonly now?: () => Date;
}

interface OidcDiscovery {
  readonly issuer?: unknown;
  readonly jwks_uri?: unknown;
  readonly code_challenge_methods_supported?: unknown;
}

const positiveDatabaseId = /^[1-9][0-9]*$/;

export async function evaluateLocalReadiness(
  environment: NodeJS.ProcessEnv,
  dependencies: ReadinessDependencies = {},
): Promise<LocalReadinessReport> {
  const checks: ReadinessCheck[] = [];
  const fetcher = dependencies.fetcher ?? fetch;
  const issuer = clean(environment.OIDC_ISSUER);
  const audience = clean(environment.OIDC_AUDIENCE);
  const jwksUrl = clean(environment.OIDC_JWKS_URL);
  const webAuthority = clean(environment.VITE_OIDC_AUTHORITY);
  const webClientId = clean(environment.VITE_OIDC_CLIENT_ID);
  const redirectUri = clean(environment.VITE_OIDC_REDIRECT_URI);
  const organizationId = clean(environment.VITE_ORGANIZATION_ID);
  const ownerSubject = clean(environment.BOOTSTRAP_OWNER_SUBJECT);
  const oidcComplete = Boolean(issuer && audience && jwksUrl && webAuthority && webClientId && redirectUri);
  const tenantComplete = Boolean(organizationId && positiveDatabaseId.test(organizationId) && ownerSubject);

  checks.push({
    id: "configuration",
    status: oidcComplete && tenantComplete && issuer === webAuthority ? "passed" : "failed",
    message: oidcComplete && tenantComplete && issuer === webAuthority
      ? "OIDC browser/API configuration and tenant identifiers are complete"
      : "OIDC browser/API configuration or tenant identifiers are incomplete or inconsistent",
  });

  if (issuer && jwksUrl) {
    const discovery = await fetchJson<OidcDiscovery>(
      `${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`,
      fetcher,
    );
    const discoveryValid = discovery.ok
      && discovery.value.issuer === issuer
      && discovery.value.jwks_uri === jwksUrl;
    checks.push({
      id: "oidc_discovery",
      status: discoveryValid ? "passed" : "failed",
      message: discoveryValid ? "OIDC discovery matches the configured issuer and JWKS endpoint" : "OIDC discovery is unavailable or inconsistent",
    });

    const methods = discovery.ok && Array.isArray(discovery.value.code_challenge_methods_supported)
      ? discovery.value.code_challenge_methods_supported
      : [];
    checks.push({
      id: "oidc_pkce",
      status: methods.includes("S256") ? "passed" : "failed",
      message: methods.includes("S256") ? "OIDC provider advertises PKCE S256" : "OIDC provider does not advertise PKCE S256",
    });

    const jwks = await fetchJson<{ readonly keys?: unknown }>(jwksUrl, fetcher);
    const hasSigningKey = jwks.ok && Array.isArray(jwks.value.keys) && jwks.value.keys.length > 0;
    checks.push({
      id: "oidc_jwks",
      status: hasSigningKey ? "passed" : "failed",
      message: hasSigningKey ? "OIDC signing keys are available" : "OIDC signing keys are unavailable",
    });
  } else {
    checks.push(
      { id: "oidc_discovery", status: "failed", message: "OIDC issuer is not configured" },
      { id: "oidc_pkce", status: "failed", message: "OIDC PKCE capability cannot be checked" },
      { id: "oidc_jwks", status: "failed", message: "OIDC JWKS endpoint is not configured" },
    );
  }

  checks.push(await fetchStatusCheck(
    "api_readiness",
    `${clean(environment.VITE_API_URL) ?? "http://127.0.0.1:4100"}/health/ready`,
    "API readiness endpoint is available",
    "API readiness endpoint is unavailable",
    fetcher,
  ));

  let webUrl = "http://127.0.0.1:4173";
  try {
    if (redirectUri) webUrl = new URL(redirectUri).origin;
  } catch {
    webUrl = "invalid";
  }
  checks.push(webUrl === "invalid"
    ? { id: "web_readiness", status: "failed", message: "Web redirect URI is invalid" }
    : await fetchStatusCheck(
        "web_readiness",
        `${webUrl}/draft`,
        "Web application is available",
        "Web application is unavailable",
        fetcher,
      ));

  if (dependencies.tenantOwnerProbe && tenantComplete) {
    try {
      const ownerReady = await dependencies.tenantOwnerProbe();
      checks.push({
        id: "tenant_owner",
        status: ownerReady ? "passed" : "failed",
        message: ownerReady ? "Configured subject owns the local organization" : "Configured subject is not the organization owner",
      });
    } catch {
      checks.push({ id: "tenant_owner", status: "failed", message: "Tenant ownership could not be verified" });
    }
  } else {
    checks.push({ id: "tenant_owner", status: "failed", message: "Tenant ownership probe is not available" });
  }

  const riotApiKey = clean(environment.RIOT_API_KEY);
  const riotConfigured = Boolean(riotApiKey && !/replace|placeholder|example/i.test(riotApiKey));
  checks.push({
    id: "riot_api_key",
    status: riotConfigured ? "passed" : "warning",
    message: riotConfigured ? "Riot API credential is configured server-side" : "Riot live ingestion remains gated until an authorized API key is configured",
  });

  const esportsApiToken = clean(environment.PANDASCORE_API_TOKEN);
  const esportsConfigured = Boolean(esportsApiToken && !/replace|placeholder|example/i.test(esportsApiToken));
  checks.push({
    id: "esports_provider",
    status: esportsConfigured ? "passed" : "warning",
    message: esportsConfigured
      ? "Professional club and match provider is configured server-side"
      : "Professional club, roster and live schedule ingestion remains gated until a platform provider is configured",
  });

  const failed = checks.some((check) => check.status === "failed");
  return {
    schemaVersion: 1,
    contract: "local-readiness-v1",
    status: failed ? "failed" : riotConfigured && esportsConfigured ? "ready" : "local_ready",
    checkedAt: (dependencies.now ?? (() => new Date()))().toISOString(),
    checks,
  };
}

async function fetchStatusCheck(
  id: string,
  url: string,
  successMessage: string,
  failureMessage: string,
  fetcher: typeof fetch,
): Promise<ReadinessCheck> {
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(5_000) });
    return {
      id,
      status: response.ok ? "passed" : "failed",
      message: response.ok ? successMessage : failureMessage,
    };
  } catch {
    return { id, status: "failed", message: failureMessage };
  }
}

async function fetchJson<T>(url: string, fetcher: typeof fetch): Promise<{ readonly ok: true; readonly value: T } | { readonly ok: false }> {
  try {
    const response = await fetcher(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(5_000) });
    if (!response.ok) return { ok: false };
    return { ok: true, value: await response.json() as T };
  } catch {
    return { ok: false };
  }
}

function clean(value: string | undefined): string | null {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}
