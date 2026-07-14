import { describe, expect, it } from "vitest";

import { ApiError } from "../errors/apiError";
import {
  decodeMatchCursor,
  decodeTimelineEventCursor,
  encodeMatchCursor,
  encodeTimelineEventCursor,
} from "./cursor";

describe("match cursor", () => {
  it("round-trips the descending creation tuple", () => {
    const cursor = {
      gameCreation: new Date("2026-07-12T12:00:00.000Z"),
      matchId: "EUW1_7123456789",
    };

    expect(decodeMatchCursor(encodeMatchCursor(cursor))).toEqual(cursor);
  });

  it("rejects malformed cursors as API input errors", () => {
    expect(() => decodeMatchCursor("not-a-cursor")).toThrowError(ApiError);
    try {
      decodeMatchCursor("not-a-cursor");
    } catch (error) {
      expect(error).toMatchObject({ statusCode: 400, code: "INVALID_CURSOR" });
    }
  });

  it("round-trips a timeline frame and event tuple", () => {
    const cursor = { frameIndex: 42, eventIndex: 7 };

    expect(decodeTimelineEventCursor(encodeTimelineEventCursor(cursor))).toEqual(cursor);
  });
});
