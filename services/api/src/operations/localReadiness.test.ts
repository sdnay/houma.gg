import { readFile } from "node:fs/promises";

import { describe, expect, it, vi } from "vitest";

import { evaluateLocalReadiness } from "./localReadiness";

const issuer = "http://127.0.0.1:8180/realms/lol-intelligence";
const jwksUrl = `${issuer}/protocol/openid-connect/certs`;
const completeEnvironment: NodeJS.ProcessEnv = {
  OIDC_ISSUER: issuer,
  OIDC_AUDIENCE: "lol-intelligence-api",
  OIDC_JWKS_URL: jwksUrl,
  VITE_OIDC_AUTHORITY: issuer,
  VITE_OIDC_CLIENT_ID: "lol-intelligence-web",
  VITE_OIDC_REDIRECT_URI: "http://127.0.0.1:4173/auth/callback",
  VITE_ORGANIZATION_ID: "42",
  BOOTSTRAP_OWNER_SUBJECT: "owner-subject",
  VITE_API_URL: "http://127.0.0.1:4100",
};

const successfulFetch: typeof fetch = (input) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.endsWith("/.well-known/openid-configuration")) {
    return Promise.resolve(Response.json({ issuer, jwks_uri: jwksUrl, code_challenge_methods_supported: ["S256"] }));
  }
  if (url === jwksUrl) return Promise.resolve(Response.json({ keys: [{ kid: "local" }] }));
  return Promise.resolve(new Response("ok", { status: 200 }));
}

describe("local readiness", () => {
  it("reports local readiness while Riot live ingestion is gated", async () => {
    const report = await evaluateLocalReadiness(completeEnvironment, {
      fetcher: vi.fn(successfulFetch),
      tenantOwnerProbe: () => Promise.resolve(true),
      now: () => new Date("2026-07-13T08:00:00Z"),
    });

    expect(report.status).toBe("local_ready");
    expect(report.checks.filter((check) => check.status === "failed")).toEqual([]);
    expect(report.checks.find((check) => check.id === "riot_api_key")?.status).toBe("warning");
    expect(report.checks.find((check) => check.id === "esports_provider")?.status).toBe("warning");
  });

  it("reports ready only when Riot and the professional data provider are configured", async () => {
    const report = await evaluateLocalReadiness({
      ...completeEnvironment,
      RIOT_API_KEY: "RGAPI-local-authorized",
      PANDASCORE_API_TOKEN: "platform-provider-token",
    }, {
      fetcher: vi.fn(successfulFetch),
      tenantOwnerProbe: () => Promise.resolve(true),
    });

    expect(report.status).toBe("ready");
    expect(report.checks.find((check) => check.id === "esports_provider")?.status).toBe("passed");
  });

  it("fails closed for incomplete OIDC configuration", async () => {
    const report = await evaluateLocalReadiness({ VITE_ORGANIZATION_ID: "42" }, {
      fetcher: vi.fn(() => Promise.resolve(new Response("ok"))),
      tenantOwnerProbe: () => Promise.resolve(false),
    });

    expect(report.status).toBe("failed");
    expect(report.checks.find((check) => check.id === "configuration")?.status).toBe("failed");
  });

  it("pins a public PKCE client and access-token API audience in the imported realm", async () => {
    const realmUrl = new URL("../../../../infra/identity/keycloak/lol-intelligence-realm.json", import.meta.url);
    const realm = JSON.parse(await readFile(realmUrl, "utf8")) as {
      users: Array<{ credentials: Array<{ value: string }> }>;
      clients: Array<{
        clientId: string;
        publicClient?: boolean;
        directAccessGrantsEnabled?: boolean;
        attributes?: Record<string, string>;
        protocolMappers?: Array<{ config: Record<string, string> }>;
      }>;
    };
    const webClient = realm.clients.find((client) => client.clientId === "lol-intelligence-web");

    expect(webClient).toMatchObject({ publicClient: true, directAccessGrantsEnabled: false });
    expect(webClient?.attributes?.["pkce.code.challenge.method"]).toBe("S256");
    expect(webClient?.protocolMappers?.[0]?.config).toMatchObject({
      "included.client.audience": "lol-intelligence-api",
      "access.token.claim": "true",
      "id.token.claim": "false",
    });
    expect(realm.users[0]?.credentials[0]?.value).toBe("${OIDC_DEV_USER_PASSWORD}");
  });
});
