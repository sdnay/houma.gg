import { z } from "zod";

import { API_BASE_URL } from "./client";

const organizationContextSchema = z.object({
  organization: z.object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    createdAt: z.string(),
  }),
  membership: z.object({ role: z.enum(["owner", "admin", "coach", "analyst", "player", "viewer"]) }),
});

const teamSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  region: z.string().nullable(),
  createdAt: z.string(),
});

const teamPageSchema = z.object({
  items: z.array(teamSchema),
  nextCursor: z.string().nullable(),
});

export type OrganizationContext = z.infer<typeof organizationContextSchema>;
export type OrganizationTeam = z.infer<typeof teamSchema>;

export async function fetchOrganizationWorkspace(
  organizationId: string,
  accessToken: string,
  baseUrl = API_BASE_URL,
  fetchImplementation: typeof fetch = fetch,
) {
  const headers = { accept: "application/json", authorization: `Bearer ${accessToken}` };
  const [contextResponse, teamsResponse] = await Promise.all([
    fetchImplementation(`${baseUrl}/v1/organizations/${organizationId}/context`, { headers, credentials: "omit" }),
    fetchImplementation(`${baseUrl}/v1/organizations/${organizationId}/teams?limit=100`, { headers, credentials: "omit" }),
  ]);
  if (!contextResponse.ok) throw new Error(`Organization context returned ${contextResponse.status}`);
  if (!teamsResponse.ok) throw new Error(`Organization teams returned ${teamsResponse.status}`);
  const [contextPayload, teamsPayload]: [unknown, unknown] = await Promise.all([contextResponse.json(), teamsResponse.json()]);
  return {
    context: organizationContextSchema.parse(contextPayload),
    teams: teamPageSchema.parse(teamsPayload).items,
  };
}
