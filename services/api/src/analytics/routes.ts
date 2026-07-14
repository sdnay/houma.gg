import type { FastifyInstance } from "fastify";

import { createAuthenticationHook, requireIdentity } from "../auth/authenticate";
import type { IdentityVerifier } from "../auth/identity";
import { organizationParamsSchema } from "../organizations/schemas";
import type { AnalyticsService } from "./analyticsService";
import {
  championBaselineQuerySchema,
  championInteractionQuerySchema,
  playerAnalyticsParamsSchema,
  privateBaselineQuerySchema,
  nextDraftActionQuerySchema,
  teamAnalyticsParamsSchema,
  teamStyleQuerySchema,
  draftOutcomeStatusQuerySchema,
  draftPlanSearchQuerySchema,
  fearlessSeriesStrategyBodySchema,
  gameplanQuerySchema,
  advancedExperimentQuerySchema,
  aramMetaQuerySchema,
} from "./schemas";
import { draftSessionParamsSchema } from "../drafts/schemas";
import { seriesParamsSchema } from "../series/schemas";

interface AnalyticsRouteOptions { readonly service: AnalyticsService; readonly identityVerifier: IdentityVerifier }

export function registerAnalyticsRoutes(app: FastifyInstance, options: AnalyticsRouteOptions): void {
  const authenticate = createAuthenticationHook(options.identityVerifier);
  app.get("/v1/organizations/:organizationId/analytics/aram-meta", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const query = aramMetaQuerySchema.parse(request.query);
    return options.service.getAramMeta(
      params.organizationId,
      requireIdentity(request).subject,
      query,
    );
  });
  app.get("/v1/organizations/:organizationId/analytics/champions", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const query = championBaselineQuerySchema.parse(request.query);
    return options.service.listChampionBaseline(
      params.organizationId,
      requireIdentity(request).subject,
      query.patch,
      query.role,
      query.limit,
    );
  });
  app.get("/v1/organizations/:organizationId/analytics/champion-interactions", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const query = championInteractionQuerySchema.parse(request.query);
    return options.service.listChampionInteractions(
      params.organizationId,
      requireIdentity(request).subject,
      query.patch,
      query.kind,
      query.championId,
      query.role,
      query.limit,
    );
  });
  app.get("/v1/organizations/:organizationId/analytics/players/:playerId/champions", { preHandler: authenticate }, async (request) => {
    const params = playerAnalyticsParamsSchema.parse(request.params);
    const query = privateBaselineQuerySchema.parse(request.query);
    return options.service.listPlayerChampionMetrics(
      params.organizationId,
      requireIdentity(request).subject,
      params.playerId,
      query.patch,
      query.role,
      query.limit,
    );
  });
  app.get("/v1/organizations/:organizationId/analytics/teams/:teamId/style", { preHandler: authenticate }, async (request) => {
    const params = teamAnalyticsParamsSchema.parse(request.params);
    const query = teamStyleQuerySchema.parse(request.query);
    return options.service.getTeamStyle(
      params.organizationId,
      requireIdentity(request).subject,
      params.teamId,
      query.patch,
    );
  });
  app.get("/v1/organizations/:organizationId/analytics/draft-actions/next", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const query = nextDraftActionQuerySchema.parse(request.query);
    return options.service.getNextDraftActionBaseline(
      params.organizationId,
      requireIdentity(request).subject,
      query.patch,
      query.firstPickSide,
      query.sequence,
      query.limit,
    );
  });
  app.get("/v1/organizations/:organizationId/analytics/draft-outcome/status", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const query = draftOutcomeStatusQuerySchema.parse(request.query);
    return options.service.getDraftOutcomeStatus(
      params.organizationId,
      requireIdentity(request).subject,
      query.patch,
    );
  });
  app.get("/v1/organizations/:organizationId/analytics/advanced-experiments", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const query = advancedExperimentQuerySchema.parse(request.query);
    return options.service.listAdvancedExperiments(
      params.organizationId,
      requireIdentity(request).subject,
      query.family,
      query.limit,
    );
  });
  app.get("/v1/organizations/:organizationId/draft-sessions/:draftSessionId/plans", { preHandler: authenticate }, async (request) => {
    const params = draftSessionParamsSchema.parse(request.params);
    const query = draftPlanSearchQuerySchema.parse(request.query);
    return options.service.searchDraftPlans(
      params.organizationId,
      requireIdentity(request).subject,
      params.draftSessionId,
      query,
    );
  });
  app.get("/v1/organizations/:organizationId/draft-sessions/:draftSessionId/gameplan", { preHandler: authenticate }, async (request) => {
    const params = draftSessionParamsSchema.parse(request.params);
    const query = gameplanQuerySchema.parse(request.query);
    return options.service.getContextualGameplan(
      params.organizationId,
      requireIdentity(request).subject,
      params.draftSessionId,
      query.limit,
    );
  });
  app.post("/v1/organizations/:organizationId/draft-series/:seriesId/strategy", { preHandler: authenticate }, async (request) => {
    const params = seriesParamsSchema.parse(request.params);
    const body = fearlessSeriesStrategyBodySchema.parse(request.body);
    return options.service.searchFearlessSeriesStrategy(
      params.organizationId,
      requireIdentity(request).subject,
      params.seriesId,
      body,
    );
  });
}
