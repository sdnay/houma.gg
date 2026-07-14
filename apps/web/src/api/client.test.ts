import { describe, expect, it, vi } from "vitest";

import { fetchApiHealth } from "./client";

describe("API health client", () => {
  it("accepts a valid readiness response", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      status: "ok",
      service: "lol-api",
      timestamp: "2026-07-12T12:00:00.000Z",
    }), { status: 200 }));

    await expect(fetchApiHealth("http://api.test", fetchImplementation)).resolves.toMatchObject({ status: "ok" });
  });

  it("rejects an unavailable API", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 503 }));

    await expect(fetchApiHealth("http://api.test", fetchImplementation)).rejects.toThrow("503");
  });
});
