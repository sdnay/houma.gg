import { describe, expect, it, vi } from "vitest";

import { listDraftSessions, recordDraftAction, updateDraftSessionStatus } from "./draftSessions";

describe("draft session client", () => {
  it("sends bearer identity and optimistic revision commands", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ revision: 8 }), {
      status: 200, headers: { "content-type": "application/json" },
    }));
    await recordDraftAction("12", "55", {
      expectedRevision: 7, side: "blue", type: "ban", championId: 266,
    }, { accessToken: "signed-token", fetchImplementation });

    expect(fetchImplementation).toHaveBeenCalledWith(
      "http://127.0.0.1:4100/v1/organizations/12/draft-sessions/55/actions",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ authorization: "Bearer signed-token" }),
        body: JSON.stringify({ expectedRevision: 7, side: "blue", type: "ban", championId: 266 }),
      }),
    );
  });

  it("preserves structured API conflict payloads", async () => {
    const payload = { code: "STALE_DRAFT_REVISION", details: { currentRevision: 9 } };
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(payload), {
      status: 409, headers: { "content-type": "application/json" },
    }));

    await expect(listDraftSessions("12", { accessToken: "signed-token", fetchImplementation }))
      .rejects.toMatchObject({ status: 409, payload });
  });

  it("sends revisioned lifecycle commands", async () => {
    const fetchImplementation = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ status: "completed" }), {
      status: 200, headers: { "content-type": "application/json" },
    }));

    await updateDraftSessionStatus("12", "55", 21, "completed", { accessToken: "signed-token", fetchImplementation });

    expect(fetchImplementation).toHaveBeenCalledWith(
      "http://127.0.0.1:4100/v1/organizations/12/draft-sessions/55/status",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ expectedRevision: 21, status: "completed" }) }),
    );
  });
});
