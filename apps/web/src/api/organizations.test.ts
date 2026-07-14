import { describe, expect, it, vi } from "vitest";

import { fetchOrganizationWorkspace } from "./organizations";

describe("organization workspace client", () => {
  it("loads context and teams in parallel with bearer identity", async () => {
    const fetchImplementation = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        organization: { id: "8", name: "Draft Club", slug: "draft-club", createdAt: "2026-07-12T00:00:00.000Z" },
        membership: { role: "coach" },
      }), { status: 200, headers: { "content-type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        items: [{ id: "12", name: "Main Roster", slug: "main-roster", region: "EUW", createdAt: "2026-07-12T00:00:00.000Z" }],
        nextCursor: null,
      }), { status: 200, headers: { "content-type": "application/json" } }));

    const workspace = await fetchOrganizationWorkspace("8", "access-token", "https://api.example.test", fetchImplementation);

    expect(workspace.context.organization.name).toBe("Draft Club");
    expect(workspace.teams).toHaveLength(1);
    expect(fetchImplementation).toHaveBeenCalledTimes(2);
    expect(fetchImplementation).toHaveBeenCalledWith(expect.stringContaining("/teams?limit=100"), expect.objectContaining({
      headers: expect.objectContaining({ authorization: "Bearer access-token" }),
    }));
  });
});
