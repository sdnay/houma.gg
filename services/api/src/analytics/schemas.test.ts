import { describe, expect, it } from "vitest";

import { aramMetaQuerySchema } from "./schemas";

describe("ARAM meta query", () => {
  it("accepts the official classic and Mayhem queue ids", () => {
    expect(aramMetaQuerySchema.parse({
      patch: "16.13",
      queueId: "450",
      championId: "147",
    })).toMatchObject({ queueId: 450, championId: 147, minGames: 30, limit: 20 });
    expect(aramMetaQuerySchema.parse({
      patch: "16.13",
      queueId: "2400",
      championId: "147",
    }).queueId).toBe(2400);
  });

  it("rejects Arena and unknown queues", () => {
    expect(() => aramMetaQuerySchema.parse({
      patch: "16.13",
      queueId: "1700",
      championId: "147",
    })).toThrow();
  });
});
