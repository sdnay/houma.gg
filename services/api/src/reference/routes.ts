import type { FastifyInstance } from "fastify";

import { createAuthenticationHook, requireIdentity } from "../auth/authenticate";
import type { IdentityVerifier } from "../auth/identity";
import { organizationParamsSchema } from "../organizations/schemas";
import type { ReferenceService } from "./referenceService";
import {
  championListQuerySchema,
  freshnessQuerySchema,
  itemListQuerySchema,
  patchListQuerySchema,
  patchRegistryQuerySchema,
  qualityReportQuerySchema,
  referencePatchParamsSchema,
} from "./schemas";

interface ReferenceRouteOptions {
  readonly service: ReferenceService;
  readonly identityVerifier: IdentityVerifier;
}

export function registerReferenceRoutes(app: FastifyInstance, options: ReferenceRouteOptions): void {
  const authenticate = createAuthenticationHook(options.identityVerifier);

  app.get(
    "/v1/organizations/:organizationId/reference/patches",
    { preHandler: authenticate },
    async (request) => {
      const params = organizationParamsSchema.parse(request.params);
      const query = patchListQuerySchema.parse(request.query);
      const identity = requireIdentity(request);
      return options.service.listPatches(
        params.organizationId,
        identity.subject,
        query.cursor,
        query.limit,
      );
    },
  );

  app.get(
    "/v1/organizations/:organizationId/reference/patch-registry",
    { preHandler: authenticate },
    async (request) => {
      const params = organizationParamsSchema.parse(request.params);
      const query = patchRegistryQuerySchema.parse(request.query);
      const identity = requireIdentity(request);
      return options.service.listPatchRegistry(
        params.organizationId,
        identity.subject,
        query,
      );
    },
  );

  app.get(
    "/v1/organizations/:organizationId/reference/patches/:version/quality",
    { preHandler: authenticate },
    async (request) => {
      const params = referencePatchParamsSchema.parse(request.params);
      const query = qualityReportQuerySchema.parse(request.query);
      const identity = requireIdentity(request);
      return options.service.getQualityReport(
        params.organizationId,
        identity.subject,
        params.version,
        query.locale,
      );
    },
  );

  app.get(
    "/v1/organizations/:organizationId/reference/freshness",
    { preHandler: authenticate },
    async (request) => {
      const params = organizationParamsSchema.parse(request.params);
      const query = freshnessQuerySchema.parse(request.query);
      const identity = requireIdentity(request);
      return options.service.getFreshness(
        params.organizationId,
        identity.subject,
        query.locale,
      );
    },
  );

  app.get(
    "/v1/organizations/:organizationId/reference/patches/:version/champions",
    { preHandler: authenticate },
    async (request) => {
      const params = referencePatchParamsSchema.parse(request.params);
      const query = championListQuerySchema.parse(request.query);
      const identity = requireIdentity(request);
      return options.service.listChampions(
        params.organizationId,
        identity.subject,
        params.version,
        query,
      );
    },
  );

  app.get(
    "/v1/organizations/:organizationId/reference/patches/:version/items",
    { preHandler: authenticate },
    async (request) => {
      const params = referencePatchParamsSchema.parse(request.params);
      const query = itemListQuerySchema.parse(request.query);
      const identity = requireIdentity(request);
      return options.service.listItems(
        params.organizationId,
        identity.subject,
        params.version,
        query,
      );
    },
  );
}
