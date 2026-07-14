import type { FastifyInstance } from "fastify";

import { createAuthenticationHook, requireIdentity } from "../auth/authenticate";
import type { IdentityVerifier } from "../auth/identity";
import {
  acceptInvitationBodySchema,
  createInvitationBodySchema,
  invitationParamsSchema,
  membershipParamsSchema,
  organizationParamsSchema,
  updateMembershipBodySchema,
} from "../organizations/schemas";
import type { MembershipService } from "./membershipService";

interface MembershipRouteOptions { readonly service: MembershipService; readonly identityVerifier: IdentityVerifier }

export function registerMembershipRoutes(app: FastifyInstance, options: MembershipRouteOptions): void {
  const authenticate = createAuthenticationHook(options.identityVerifier);
  app.get("/v1/organizations/:organizationId/memberships", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    return options.service.listMemberships(params.organizationId, requireIdentity(request).subject);
  });
  app.patch("/v1/organizations/:organizationId/memberships/:membershipId", { preHandler: authenticate }, async (request) => {
    const params = membershipParamsSchema.parse(request.params);
    const body = updateMembershipBodySchema.parse(request.body);
    return options.service.updateMembership(params.organizationId, requireIdentity(request).subject, params.membershipId, body);
  });
  app.delete("/v1/organizations/:organizationId/memberships/:membershipId", { preHandler: authenticate }, async (request) => {
    const params = membershipParamsSchema.parse(request.params);
    return options.service.removeMembership(params.organizationId, requireIdentity(request).subject, params.membershipId);
  });
  app.get("/v1/organizations/:organizationId/invitations", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    return options.service.listInvitations(params.organizationId, requireIdentity(request).subject);
  });
  app.post("/v1/organizations/:organizationId/invitations", { preHandler: authenticate }, async (request, reply) => {
    const params = organizationParamsSchema.parse(request.params);
    const body = createInvitationBodySchema.parse(request.body);
    return reply.code(201).send(await options.service.createInvitation(params.organizationId, requireIdentity(request).subject, body));
  });
  app.delete("/v1/organizations/:organizationId/invitations/:invitationId", { preHandler: authenticate }, async (request) => {
    const params = invitationParamsSchema.parse(request.params);
    return options.service.revokeInvitation(params.organizationId, requireIdentity(request).subject, params.invitationId);
  });
  app.post("/v1/organizations/:organizationId/invitations/accept", { preHandler: authenticate }, async (request) => {
    const params = organizationParamsSchema.parse(request.params);
    const body = acceptInvitationBodySchema.parse(request.body);
    return options.service.acceptInvitation(params.organizationId, requireIdentity(request).subject, body.token);
  });
}
