import { describe, expect, it } from "vitest";

import { readWebAuthConfig } from "./config";

describe("web auth configuration", () => {
  it("keeps authentication disabled when public OIDC values are absent", () => {
    expect(readWebAuthConfig({} as ImportMetaEnv)).toEqual({ oidc: null, organizationId: null });
  });

  it("builds a public authorization-code configuration", () => {
    const config = readWebAuthConfig({
      VITE_OIDC_AUTHORITY: "https://identity.example.com/",
      VITE_OIDC_CLIENT_ID: "lol-web",
      VITE_OIDC_REDIRECT_URI: "http://127.0.0.1:4173/auth/callback",
      VITE_ORGANIZATION_ID: "42",
    } as unknown as ImportMetaEnv);

    expect(config.organizationId).toBe("42");
    expect(config.oidc).toMatchObject({
      authority: "https://identity.example.com/",
      client_id: "lol-web",
      response_type: "code",
      scope: "openid profile",
      post_logout_redirect_uri: "http://127.0.0.1:4173",
    });
  });

  it("rejects partial OIDC and invalid tenant configuration", () => {
    expect(() => readWebAuthConfig({ VITE_OIDC_CLIENT_ID: "lol-web" } as unknown as ImportMetaEnv)).toThrow(/configured together/);
    expect(() => readWebAuthConfig({ VITE_ORGANIZATION_ID: "alpha" } as unknown as ImportMetaEnv)).toThrow(/positive database id/);
  });
});
