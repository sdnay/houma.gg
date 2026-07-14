import type { FastifyInstance } from "fastify";

import { createAuthenticationHook, requireIdentity } from "../auth/authenticate";
import type { IdentityVerifier } from "../auth/identity";
import type { DraftService } from "./draftService";
import {
  createDraftSessionBodySchema,
  draftSessionParamsSchema,
  paginationQuerySchema,
  recordDraftActionBodySchema,
  revertDraftActionBodySchema,
  updateDraftStatusBodySchema,
} from "./schemas";
import { organizationParamsSchema } from "../organizations/schemas";

interface DraftRouteOptions { readonly service: DraftService; readonly identityVerifier: IdentityVerifier }

export function registerDraftRoutes(app: FastifyInstance, options: DraftRouteOptions): void {
  const authenticate = createAuthenticationHook(options.identityVerifier);

  app.get("/v1/organizations/:organizationId/draft-sessions", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const query = paginationQuerySchema.parse(request.query);
    return options.service.list(params.organizationId, requireIdentity(request).subject, query.cursor, query.limit);
  });

  app.post("/v1/organizations/:organizationId/draft-sessions", { preHandler: authenticate }, async (request, reply) => {
    const params = organizationParamsSchema.parse(request.params);
    const body = createDraftSessionBodySchema.parse(request.body);
    const result = await options.service.create(params.organizationId, requireIdentity(request).subject, body);
    return reply.code(201).send(result);
  });

  app.get("/v1/organizations/:organizationId/draft-sessions/:draftSessionId", { preHandler: authenticate }, async (request) => {
    const params = draftSessionParamsSchema.parse(request.params);
    return options.service.get(params.organizationId, requireIdentity(request).subject, params.draftSessionId);
  });

  app.post("/v1/organizations/:organizationId/draft-sessions/:draftSessionId/actions", { preHandler: authenticate }, async (request) => {
    const params = draftSessionParamsSchema.parse(request.params);
    const body = recordDraftActionBodySchema.parse(request.body);
    return options.service.recordAction(params.organizationId, requireIdentity(request).subject, params.draftSessionId, body);
  });

  app.post("/v1/organizations/:organizationId/draft-sessions/:draftSessionId/actions/revert-last", { preHandler: authenticate }, async (request) => {
    const params = draftSessionParamsSchema.parse(request.params);
    const body = revertDraftActionBodySchema.parse(request.body);
    return options.service.revertLast(params.organizationId, requireIdentity(request).subject, params.draftSessionId, body);
  });

  app.patch("/v1/organizations/:organizationId/draft-sessions/:draftSessionId/status", { preHandler: authenticate }, async (request) => {
    const params = draftSessionParamsSchema.parse(request.params);
    const body = updateDraftStatusBodySchema.parse(request.body);
    return options.service.updateStatus(params.organizationId, requireIdentity(request).subject, params.draftSessionId, body);
  });
}
