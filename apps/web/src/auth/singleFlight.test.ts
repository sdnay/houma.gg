import { describe, expect, it, vi } from "vitest";

import { createKeyedSingleFlight } from "./singleFlight";

describe("keyed single flight", () => {
  it("reuses one callback exchange for the same URL", async () => {
    const exchange = vi.fn(async () => "authenticated");
    const singleFlight = createKeyedSingleFlight<string>();

    const first = singleFlight.run("callback?state=one", exchange);
    const second = singleFlight.run("callback?state=one", exchange);

    await expect(Promise.all([first, second])).resolves.toEqual(["authenticated", "authenticated"]);
    expect(exchange).toHaveBeenCalledTimes(1);
  });

  it("starts a new exchange for a different callback URL", async () => {
    const exchange = vi.fn(async () => "authenticated");
    const singleFlight = createKeyedSingleFlight<string>();

    await singleFlight.run("callback?state=one", exchange);
    await singleFlight.run("callback?state=two", exchange);

    expect(exchange).toHaveBeenCalledTimes(2);
  });
});
