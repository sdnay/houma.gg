import type { FastifyInstance } from "fastify";

import { createAuthenticationHook, requireIdentity } from "../auth/authenticate";
import type { IdentityVerifier } from "../auth/identity";
import { organizationParamsSchema } from "../organizations/schemas";
import type { MatchService } from "./matchService";
import {
  matchListQuerySchema,
  matchParamsSchema,
  timelineEventListQuerySchema,
} from "./schemas";

interface MatchRouteOptions {
  readonly service: MatchService;
  readonly identityVerifier: IdentityVerifier;
}

export function registerMatchRoutes(app: FastifyInstance, options: MatchRouteOptions): void {
  const authenticate = createAuthenticationHook(options.identityVerifier);

  app.get(
    "/v1/organizations/:organizationId/matches",
    { preHandler: authenticate },
    async (request) => {
      const params = organizationParamsSchema.parse(request.params);
      const query = matchListQuerySchema.parse(request.query);
      const identity = requireIdentity(request);
      return options.service.listMatches(params.organizationId, identity.subject, query);
    },
  );

  app.get(
    "/v1/organizations/:organizationId/matches/:matchId",
    { preHandler: authenticate },
    async (request) => {
      const params = matchParamsSchema.parse(request.params);
      const identity = requireIdentity(request);
      return options.service.getMatch(params.organizationId, identity.subject, params.matchId);
    },
  );

  app.get(
    "/v1/organizations/:organizationId/matches/:matchId/timeline/events",
    { preHandler: authenticate },
    async (request) => {
      const params = matchParamsSchema.parse(request.params);
      const query = timelineEventListQuerySchema.parse(request.query);
      const identity = requireIdentity(request);
      return options.service.listTimelineEvents(
        params.organizationId,
        identity.subject,
        params.matchId,
        query,
      );
    },
  );
}
