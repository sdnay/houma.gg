import type { FastifyInstance } from "fastify";

import { createAuthenticationHook, requireIdentity } from "../auth/authenticate";
import type { IdentityVerifier } from "../auth/identity";
import { organizationParamsSchema } from "../organizations/schemas";
import type { AgentService } from "./agentService";
import { agentReportBodySchema, agentRunListQuerySchema } from "./schemas";

interface Options { readonly service: AgentService; readonly identityVerifier: IdentityVerifier }

export function registerAgentRoutes(app: FastifyInstance, options: Options): void {
  const authenticate = createAuthenticationHook(options.identityVerifier);
  app.post("/v1/organizations/:organizationId/agents/reports", { preHandler: authenticate }, async (request, reply) => {
    const params = organizationParamsSchema.parse(request.params);
    const body = agentReportBodySchema.parse(request.body);
    const run = await options.service.run(params.organizationId, requireIdentity(request).subject, body);
    return reply.code(201).send(run);
  });
  app.get("/v1/organizations/:organizationId/agents/runs", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const query = agentRunListQuerySchema.parse(request.query);
    return options.service.list(params.organizationId, requireIdentity(request).subject, query.agent, query.limit);
  });
}
