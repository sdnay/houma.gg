import type { FastifyInstance } from "fastify";

import { createAuthenticationHook, requireIdentity } from "../auth/authenticate";
import type { IdentityVerifier } from "../auth/identity";
import { organizationParamsSchema } from "../organizations/schemas";
import type { DataOperationsService } from "./dataOperationsService";
import {
  createDataSourceBodySchema,
  createIngestionRequestsBodySchema,
  dataSourceParamsSchema,
  ingestionRequestListQuerySchema,
  ingestionRequestParamsSchema,
  updateDataSourceStatusBodySchema,
} from "./schemas";

interface DataOperationsRouteOptions {
  readonly service: DataOperationsService;
  readonly identityVerifier: IdentityVerifier;
}

export function registerDataOperationsRoutes(app: FastifyInstance, options: DataOperationsRouteOptions): void {
  const authenticate = createAuthenticationHook(options.identityVerifier);

  app.get("/v1/organizations/:organizationId/data-sources", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    return options.service.listDataSources(params.organizationId, requireIdentity(request).subject);
  });

  app.post("/v1/organizations/:organizationId/data-sources", { preHandler: authenticate }, async (request, reply) => {
    const params = organizationParamsSchema.parse(request.params);
    const input = createDataSourceBodySchema.parse(request.body);
    return reply.code(201).send(await options.service.createDataSource(params.organizationId, requireIdentity(request).subject, input));
  });

  app.patch("/v1/organizations/:organizationId/data-sources/:dataSourceId/status", { preHandler: authenticate }, async (request) => {
    const params = dataSourceParamsSchema.parse(request.params);
    const input = updateDataSourceStatusBodySchema.parse(request.body);
    return options.service.updateDataSourceStatus(params.organizationId, requireIdentity(request).subject, params.dataSourceId, input);
  });

  app.get("/v1/organizations/:organizationId/ingestion-requests", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const query = ingestionRequestListQuerySchema.parse(request.query);
    return options.service.listIngestionRequests(params.organizationId, requireIdentity(request).subject, query);
  });

  app.post("/v1/organizations/:organizationId/ingestion-requests", { preHandler: authenticate }, async (request, reply) => {
    const params = organizationParamsSchema.parse(request.params);
    const input = createIngestionRequestsBodySchema.parse(request.body);
    return reply.code(202).send(await options.service.createIngestionRequests(params.organizationId, requireIdentity(request).subject, input));
  });

  app.post("/v1/organizations/:organizationId/ingestion-requests/:requestId/retry", { preHandler: authenticate }, async (request) => {
    const params = ingestionRequestParamsSchema.parse(request.params);
    return options.service.retryIngestionRequest(params.organizationId, requireIdentity(request).subject, params.requestId);
  });

  app.delete("/v1/organizations/:organizationId/ingestion-requests/:requestId", { preHandler: authenticate }, async (request) => {
    const params = ingestionRequestParamsSchema.parse(request.params);
    return options.service.cancelIngestionRequest(params.organizationId, requireIdentity(request).subject, params.requestId);
  });
}
