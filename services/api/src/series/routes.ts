import type { FastifyInstance } from "fastify";

import { createAuthenticationHook, requireIdentity } from "../auth/authenticate";
import type { IdentityVerifier } from "../auth/identity";
import { organizationParamsSchema } from "../organizations/schemas";
import { capitalQuerySchema, createSeriesBodySchema, listSeriesQuerySchema, recordSeriesResultBodySchema, seriesParamsSchema } from "./schemas";
import type { SeriesService } from "./seriesService";

interface SeriesRouteOptions { readonly service: SeriesService; readonly identityVerifier: IdentityVerifier }

export function registerSeriesRoutes(app: FastifyInstance, options: SeriesRouteOptions): void {
  const authenticate = createAuthenticationHook(options.identityVerifier);

  app.get("/v1/organizations/:organizationId/draft-series", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const query = listSeriesQuerySchema.parse(request.query);
    return options.service.list(params.organizationId, requireIdentity(request).subject, query.limit);
  });

  app.post("/v1/organizations/:organizationId/draft-series", { preHandler: authenticate }, async (request, reply) => {
    const params = organizationParamsSchema.parse(request.params);
    const body = createSeriesBodySchema.parse(request.body);
    const result = await options.service.create(params.organizationId, requireIdentity(request).subject, body);
    return reply.code(201).send(result);
  });

  app.get("/v1/organizations/:organizationId/draft-series/:seriesId/capital", { preHandler: authenticate }, async (request) => {
    const params = seriesParamsSchema.parse(request.params);
    const query = capitalQuerySchema.parse(request.query);
    return options.service.capital(params.organizationId, requireIdentity(request).subject, params.seriesId, query.beforeGame);
  });

  app.post("/v1/organizations/:organizationId/draft-series/:seriesId/results", { preHandler: authenticate }, async (request, reply) => {
    const params = seriesParamsSchema.parse(request.params);
    const body = recordSeriesResultBodySchema.parse(request.body);
    const result = await options.service.recordResult(
      params.organizationId,
      requireIdentity(request).subject,
      params.seriesId,
      body,
    );
    return reply.code(201).send(result);
  });
}
