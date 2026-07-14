import type { FastifyInstance } from "fastify";

import { createAuthenticationHook, requireIdentity } from "../auth/authenticate";
import type { IdentityVerifier } from "../auth/identity";
import type { ProMatchService } from "./proMatchService";
import { proMatchOrganizationParamsSchema, proMatchQuerySchema } from "./schemas";

interface ProMatchRouteOptions {
  readonly service: ProMatchService;
  readonly identityVerifier: IdentityVerifier;
}

export function registerProMatchRoutes(app: FastifyInstance, options: ProMatchRouteOptions): void {
  const authenticate = createAuthenticationHook(options.identityVerifier);

  app.get("/v1/organizations/:organizationId/pro-matches", { preHandler: authenticate }, async (request) => {
    const params = proMatchOrganizationParamsSchema.parse(request.params);
    const query = proMatchQuerySchema.parse(request.query);
    const identity = requireIdentity(request);
    return options.service.list(params.organizationId, identity.subject, query);
  });
}
