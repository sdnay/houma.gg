import type { FastifyInstance } from "fastify";

import { createAuthenticationHook, requireIdentity } from "../auth/authenticate";
import type { IdentityVerifier } from "../auth/identity";
import type { OrganizationService } from "./organizationService";
import {
  createPlayerAccountBodySchema,
  createPlayerBodySchema,
  createTeamBodySchema,
  descendingPaginationQuerySchema,
  esportsScoutingQuerySchema,
  esportsTeamParamsSchema,
  esportsTeamSearchQuerySchema,
  linkClubBodySchema,
  organizationParamsSchema,
  paginationQuerySchema,
  playerParamsSchema,
} from "./schemas";

interface OrganizationRouteOptions {
  readonly service: OrganizationService;
  readonly identityVerifier: IdentityVerifier;
}

export function registerOrganizationRoutes(app: FastifyInstance, options: OrganizationRouteOptions): void {
  const authenticate = createAuthenticationHook(options.identityVerifier);

  app.get("/v1/organizations/:organizationId/context", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const identity = requireIdentity(request);
    return options.service.getContext(params.organizationId, identity.subject);
  });

  app.get("/v1/organizations/:organizationId/teams", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const query = paginationQuerySchema.parse(request.query);
    const identity = requireIdentity(request);
    return options.service.listTeams(params.organizationId, identity.subject, query.cursor, query.limit);
  });

  app.get("/v1/organizations/:organizationId/esports-teams", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const query = esportsTeamSearchQuerySchema.parse(request.query);
    const identity = requireIdentity(request);
    return options.service.searchEsportsTeams(
      params.organizationId,
      identity.subject,
      query.query,
      query.region,
      query.limit,
    );
  });

  app.get("/v1/organizations/:organizationId/esports-teams/:esportsTeamId/scouting-context", { preHandler: authenticate }, async (request) => {
    const params = esportsTeamParamsSchema.parse(request.params);
    const query = esportsScoutingQuerySchema.parse(request.query);
    const identity = requireIdentity(request);
    return options.service.getEsportsTeamScoutingContext(
      params.organizationId,
      identity.subject,
      params.esportsTeamId,
      query.patch,
    );
  });

  app.get("/v1/organizations/:organizationId/club-profile", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const identity = requireIdentity(request);
    return options.service.getClubProfile(params.organizationId, identity.subject);
  });

  app.put("/v1/organizations/:organizationId/club-profile", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const body = linkClubBodySchema.parse(request.body);
    const identity = requireIdentity(request);
    return options.service.linkClubProfile(params.organizationId, identity.subject, body);
  });

  app.post("/v1/organizations/:organizationId/teams", { preHandler: authenticate }, async (request, reply) => {
    const params = organizationParamsSchema.parse(request.params);
    const body = createTeamBodySchema.parse(request.body);
    const identity = requireIdentity(request);
    const team = await options.service.createTeam(params.organizationId, identity.subject, body);
    return reply.code(201).send(team);
  });

  app.get("/v1/organizations/:organizationId/players", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const query = paginationQuerySchema.parse(request.query);
    const identity = requireIdentity(request);
    return options.service.listPlayers(params.organizationId, identity.subject, query.cursor, query.limit);
  });

  app.get("/v1/organizations/:organizationId/account-coverage", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const identity = requireIdentity(request);
    return options.service.getAccountCoverage(params.organizationId, identity.subject);
  });

  app.post("/v1/organizations/:organizationId/players", { preHandler: authenticate }, async (request, reply) => {
    const params = organizationParamsSchema.parse(request.params);
    const body = createPlayerBodySchema.parse(request.body);
    const identity = requireIdentity(request);
    const player = await options.service.createPlayer(params.organizationId, identity.subject, body);
    return reply.code(201).send(player);
  });

  app.get("/v1/organizations/:organizationId/players/:playerId/accounts", { preHandler: authenticate }, async (request) => {
    const params = playerParamsSchema.parse(request.params);
    const query = paginationQuerySchema.parse(request.query);
    const identity = requireIdentity(request);
    return options.service.listPlayerAccounts(
      params.organizationId,
      identity.subject,
      params.playerId,
      query.cursor,
      query.limit,
    );
  });

  app.post("/v1/organizations/:organizationId/players/:playerId/accounts", { preHandler: authenticate }, async (request, reply) => {
    const params = playerParamsSchema.parse(request.params);
    const body = createPlayerAccountBodySchema.parse(request.body);
    const identity = requireIdentity(request);
    const account = await options.service.createPlayerAccount(
      params.organizationId,
      identity.subject,
      params.playerId,
      body,
    );
    return reply.code(201).send(account);
  });

  app.get("/v1/organizations/:organizationId/audit-events", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const query = descendingPaginationQuerySchema.parse(request.query);
    const identity = requireIdentity(request);
    return options.service.listAuditEvents(params.organizationId, identity.subject, query.cursor, query.limit);
  });
}
