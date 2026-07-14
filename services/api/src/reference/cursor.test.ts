import { describe, expect, it } from "vitest";

import { ApiError } from "../errors/apiError";
import { decodePatchCursor, encodePatchCursor } from "./cursor";

describe("reference patch cursor", () => {
  it("round-trips a semantic version tuple", () => {
    const value = { major: 16, minor: 13, build: 1, id: "9223372036854775000" };

    expect(decodePatchCursor(encodePatchCursor(value))).toEqual(value);
  });

  it("rejects malformed cursors as API input errors", () => {
    expect(() => decodePatchCursor("not-a-cursor")).toThrowError(ApiError);
    try {
      decodePatchCursor("not-a-cursor");
    } catch (error) {
      expect(error).toMatchObject({ statusCode: 400, code: "INVALID_CURSOR" });
    }
  });
});
