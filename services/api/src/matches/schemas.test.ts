import { describe, expect, it } from "vitest";

import {
  matchListQuerySchema,
  matchParamsSchema,
  timelineEventListQuerySchema,
} from "./schemas";

describe("match request schemas", () => {
  it("parses bounded filters and ISO date ranges", () => {
    const query = matchListQuerySchema.parse({
      limit: "25",
      queueId: "450",
      platformId: "EUW1",
      gameMode: "ARAM",
      championId: "266",
      dateFrom: "2026-07-01T00:00:00.000Z",
      dateTo: "2026-07-31T23:59:59.000Z",
    });

    expect(query).toMatchObject({
      limit: 25,
      queueId: 450,
      championId: 266,
      platformId: "EUW1",
      gameMode: "ARAM",
    });
    expect(query.dateFrom).toBeInstanceOf(Date);
  });

  it("rejects reversed ranges and malformed match ids", () => {
    expect(() => matchListQuerySchema.parse({
      dateFrom: "2026-08-01T00:00:00.000Z",
      dateTo: "2026-07-01T00:00:00.000Z",
    })).toThrow();
    expect(() => matchParamsSchema.parse({ organizationId: "1", matchId: "latest" })).toThrow();
  });

  it("parses bounded timeline filters and rejects reversed timestamps", () => {
    expect(timelineEventListQuerySchema.parse({
      eventType: "ITEM_PURCHASED",
      participantId: "1",
      itemOnly: "true",
      timestampFrom: "100",
      timestampTo: "200",
    })).toMatchObject({
      eventType: "ITEM_PURCHASED",
      participantId: 1,
      itemOnly: true,
      timestampFrom: 100,
      timestampTo: 200,
    });
    expect(() => timelineEventListQuerySchema.parse({
      timestampFrom: "201",
      timestampTo: "200",
    })).toThrow();
  });
});
