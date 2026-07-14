import { afterEach, describe, expect, it } from "vitest";

import { buildApp } from "./app";

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("API health endpoints", () => {
  it("reports liveness without touching dependencies", async () => {
    const app = await buildApp({ readinessProbe: () => Promise.resolve() });
    apps.push(app);

    const response = await app.inject({ method: "GET", url: "/health/live" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "ok", service: "lol-api" });
  });

  it("reports readiness when PostgreSQL is reachable", async () => {
    const app = await buildApp({ readinessProbe: () => Promise.resolve() });
    apps.push(app);

    const response = await app.inject({ method: "GET", url: "/health/ready" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "ok" });
  });

  it("returns 503 when a dependency is unavailable", async () => {
    const app = await buildApp({
      readinessProbe: () => Promise.reject(new Error("database unavailable")),
    });
    apps.push(app);

    const response = await app.inject({ method: "GET", url: "/health/ready" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ status: "unavailable" });
  });
});

describe("API browser access", () => {
  it("allows authenticated mutation methods during CORS preflight", async () => {
    const origin = "http://127.0.0.1:4173";
    const app = await buildApp({
      readinessProbe: () => Promise.resolve(),
      corsOrigins: [origin],
    });
    apps.push(app);

    const response = await app.inject({
      method: "OPTIONS",
      url: "/v1/organizations/1/data-sources/1/status",
      headers: {
        origin,
        "access-control-request-method": "PATCH",
        "access-control-request-headers": "authorization,content-type",
      },
    });

    expect(response.statusCode).toBe(204);
    expect(response.headers["access-control-allow-origin"]).toBe(origin);
    expect(response.headers["access-control-allow-methods"]).toContain("PATCH");
    expect(response.headers["access-control-allow-headers"]).toContain("authorization");
  });
});
