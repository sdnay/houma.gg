import { describe, expect, it } from "vitest";

import { readEnvironment } from "./environment";

describe("API environment", () => {
  it("parses explicit values and CORS origins", () => {
    const environment = readEnvironment({
      DATABASE_URL: "postgres://lol_api:secret@localhost:5432/lol_intelligence",
      API_PORT: "4200",
      CORS_ORIGINS: "https://staff.example, https://review.example",
    });

    expect(environment.port).toBe(4200);
    expect(environment.corsOrigins).toEqual(["https://staff.example", "https://review.example"]);
    expect(environment.oidc).toBeNull();
  });

  it("rejects a missing database URL", () => {
    expect(() => readEnvironment({})).toThrow();
  });

  it("requires a complete OIDC configuration", () => {
    expect(() => readEnvironment({
      DATABASE_URL: "postgres://localhost/app",
      OIDC_ISSUER: "https://identity.example",
    })).toThrow();
  });
});
