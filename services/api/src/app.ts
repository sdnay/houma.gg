import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import Fastify, { LogController, type FastifyInstance } from "fastify";

import { AnalyticsService } from "./analytics/analyticsService";
import { registerAnalyticsRoutes } from "./analytics/routes";
import { AgentService } from "./agents/agentService";
import { registerAgentRoutes } from "./agents/routes";

import { unavailableIdentityVerifier, type IdentityVerifier } from "./auth/identity";
import type { DatabaseClient } from "./database/client";
import { DataOperationsService } from "./dataOperations/dataOperationsService";
import { registerDataOperationsRoutes } from "./dataOperations/routes";
import { DraftService } from "./drafts/draftService";
import { registerDraftRoutes } from "./drafts/routes";
import { normalizeApiError } from "./errors/apiError";
import { MatchService } from "./matches/matchService";
import { registerMatchRoutes } from "./matches/routes";
import { OrganizationService } from "./organizations/organizationService";
import { registerOrganizationRoutes } from "./organizations/routes";
import { ReferenceService } from "./reference/referenceService";
import { registerReferenceRoutes } from "./reference/routes";
import { registerSeriesRoutes } from "./series/routes";
import { SeriesService } from "./series/seriesService";
import { MembershipService } from "./memberships/membershipService";
import { registerMembershipRoutes } from "./memberships/routes";
import { ProMatchService } from "./proMatches/proMatchService";
import { registerProMatchRoutes } from "./proMatches/routes";

export interface BuildAppOptions {
  readonly readinessProbe: () => Promise<void>;
  readonly corsOrigins?: readonly string[];
  readonly logger?: boolean | { readonly level: string };
  readonly database?: DatabaseClient;
  readonly identityVerifier?: IdentityVerifier;
}

const healthResponseSchema = {
  type: "object",
  additionalProperties: false,
  required: ["status", "service", "timestamp"],
  properties: {
    status: { type: "string" },
    service: { type: "string" },
    timestamp: { type: "string", format: "date-time" },
  },
} as const;

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
    logController: new LogController({ disableRequestLogging: false }),
    requestIdHeader: "x-request-id",
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });
  await app.register(cors, {
    origin: options.corsOrigins ? [...options.corsOrigins] : false,
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: "1 minute",
  });

  app.decorateRequest("identity", null);

  app.get("/health/live", {
    schema: {
      response: { 200: healthResponseSchema },
    },
  }, () => ({
    status: "ok",
    service: "lol-api",
    timestamp: new Date().toISOString(),
  }));

  app.get("/health/ready", {
    schema: {
      response: {
        200: healthResponseSchema,
        503: healthResponseSchema,
      },
    },
  }, async (_request, reply) => {
    try {
      await options.readinessProbe();
      return {
        status: "ok",
        service: "lol-api",
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      app.log.error({ error }, "Readiness probe failed");
      return reply.code(503).send({
        status: "unavailable",
        service: "lol-api",
        timestamp: new Date().toISOString(),
      });
    }
  });

  if (options.database) {
    const identityVerifier = options.identityVerifier ?? unavailableIdentityVerifier;
    const analyticsService = new AnalyticsService(options.database);
    registerOrganizationRoutes(app, {
      service: new OrganizationService(options.database),
      identityVerifier,
    });
    registerReferenceRoutes(app, {
      service: new ReferenceService(options.database),
      identityVerifier,
    });
    registerMatchRoutes(app, {
      service: new MatchService(options.database),
      identityVerifier,
    });
    registerDraftRoutes(app, {
      service: new DraftService(options.database),
      identityVerifier,
    });
    registerAnalyticsRoutes(app, {
      service: analyticsService,
      identityVerifier,
    });
    registerAgentRoutes(app, {
      service: new AgentService(options.database, analyticsService),
      identityVerifier,
    });
    registerSeriesRoutes(app, {
      service: new SeriesService(options.database),
      identityVerifier,
    });
    registerMembershipRoutes(app, {
      service: new MembershipService(options.database),
      identityVerifier,
    });
    registerDataOperationsRoutes(app, {
      service: new DataOperationsService(options.database),
      identityVerifier,
    });
    registerProMatchRoutes(app, {
      service: new ProMatchService(options.database),
      identityVerifier,
    });
  }

  app.setErrorHandler((error, _request, reply) => {
    const apiError = normalizeApiError(error);
    if (apiError.statusCode >= 500) {
      app.log.error({ error }, "API request failed");
    }

    const body = apiError.details === undefined
      ? { code: apiError.code, message: apiError.message }
      : { code: apiError.code, message: apiError.message, details: apiError.details };

    return reply.code(apiError.statusCode).send(body);
  });

  return app;
}
