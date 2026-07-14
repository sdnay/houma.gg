import { describe, expect, it } from "vitest";

import { isDraftStatusTransitionAllowed } from "./draftStatus";

describe("draft session status transitions", () => {
  it("allows the forward lifecycle and early archival", () => {
    expect(isDraftStatusTransitionAllowed("setup", "in_progress")).toBe(true);
    expect(isDraftStatusTransitionAllowed("setup", "archived")).toBe(true);
    expect(isDraftStatusTransitionAllowed("in_progress", "completed")).toBe(true);
    expect(isDraftStatusTransitionAllowed("completed", "archived")).toBe(true);
  });

  it("prevents reopening, skipping completion and repeated transitions", () => {
    expect(isDraftStatusTransitionAllowed("setup", "completed")).toBe(false);
    expect(isDraftStatusTransitionAllowed("completed", "in_progress")).toBe(false);
    expect(isDraftStatusTransitionAllowed("archived", "archived")).toBe(false);
    expect(isDraftStatusTransitionAllowed("unknown", "archived")).toBe(false);
  });
});
