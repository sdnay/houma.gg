import { createHash, randomBytes } from "node:crypto";

import type { DatabaseClient } from "../database/client";
import type { TenantTransaction } from "../database/tenantTransaction";
import { withTenantTransaction } from "../database/tenantTransaction";
import { ApiError } from "../errors/apiError";
import { withOrganizationPermission } from "../organizations/organizationAccess";
import type { CreateInvitationInput, UpdateMembershipInput } from "../organizations/schemas";

interface MembershipRow {
  readonly id: string;
  readonly user_subject: string;
  readonly role: string;
  readonly created_at: Date;
  readonly updated_at: Date;
}

interface InvitationRow {
  readonly id: string;
  readonly invitee_email: string;
  readonly role: string;
  readonly status: "pending" | "accepted" | "revoked" | "expired";
  readonly expires_at: Date;
  readonly invited_by_subject: string;
  readonly accepted_by_subject: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly accepted_at: Date | null;
  readonly revoked_at: Date | null;
}

interface InvitationTokenRow extends InvitationRow {
  readonly token_sha256: string;
}

export class MembershipService {
  constructor(private readonly database: DatabaseClient) {}

  async listMemberships(organizationId: string, subject: string) {
    return withOrganizationPermission(this.database, organizationId, subject, "membership:read", async (transaction) => {
      const rows = await transaction<MembershipRow[]>`
        select id, user_subject, role, created_at, updated_at
        from app.organization_memberships
        where organization_id = ${organizationId}
        order by id
      `;
      return { items: rows.map(mapMembership) };
    });
  }

  async updateMembership(
    organizationId: string,
    subject: string,
    membershipId: string,
    input: UpdateMembershipInput,
  ) {
    return withOrganizationPermission(this.database, organizationId, subject, "membership:manage", async (transaction) => {
      const membership = await lockMembership(transaction, organizationId, membershipId);
      if (membership.role === "owner") throw new ApiError(409, "OWNER_MEMBERSHIP_IMMUTABLE", "The owner membership cannot be changed");
      const rows = await transaction<MembershipRow[]>`
        update app.organization_memberships set role = ${input.role}
        where organization_id = ${organizationId} and id = ${membershipId}
        returning id, user_subject, role, created_at, updated_at
      `;
      await writeAudit(transaction, organizationId, subject, "membership.updated", "organization_membership", membershipId, {
        userSubject: membership.user_subject,
        previousRole: membership.role,
        role: input.role,
      });
      return mapMembership(rows[0]!);
    });
  }

  async removeMembership(organizationId: string, subject: string, membershipId: string) {
    return withOrganizationPermission(this.database, organizationId, subject, "membership:manage", async (transaction) => {
      const membership = await lockMembership(transaction, organizationId, membershipId);
      if (membership.role === "owner") throw new ApiError(409, "OWNER_MEMBERSHIP_IMMUTABLE", "The owner membership cannot be removed");
      if (membership.user_subject === subject) throw new ApiError(409, "SELF_MEMBERSHIP_REMOVAL_BLOCKED", "Use an ownership transfer workflow before leaving the organization");
      await transaction`
        delete from app.organization_memberships
        where organization_id = ${organizationId} and id = ${membershipId}
      `;
      await writeAudit(transaction, organizationId, subject, "membership.removed", "organization_membership", membershipId, {
        userSubject: membership.user_subject,
        role: membership.role,
      });
      return { removed: true };
    });
  }

  async listInvitations(organizationId: string, subject: string) {
    return withOrganizationPermission(this.database, organizationId, subject, "membership:manage", async (transaction) => {
      await expireInvitations(transaction, organizationId);
      const rows = await transaction<InvitationRow[]>`
        select id, invitee_email, role, status, expires_at, invited_by_subject,
          accepted_by_subject, created_at, updated_at, accepted_at, revoked_at
        from app.organization_invitations
        where organization_id = ${organizationId}
        order by created_at desc, id desc
        limit 100
      `;
      return { items: rows.map(mapInvitation) };
    });
  }

  async createInvitation(organizationId: string, subject: string, input: CreateInvitationInput) {
    return withOrganizationPermission(this.database, organizationId, subject, "membership:manage", async (transaction) => {
      await expireInvitations(transaction, organizationId);
      const email = input.email.toLocaleLowerCase("en-US");
      const pending = await transaction<{ id: string }[]>`
        select id from app.organization_invitations
        where organization_id = ${organizationId} and invitee_email = ${email} and status = 'pending'
      `;
      if (pending[0]) throw new ApiError(409, "INVITATION_ALREADY_PENDING", "A pending invitation already exists for this email");
      const token = randomBytes(32).toString("base64url");
      const tokenSha256 = hashToken(token);
      const rows = await transaction<InvitationRow[]>`
        insert into app.organization_invitations (
          organization_id, invitee_email, role, token_sha256, expires_at,
          invited_by_subject
        ) values (
          ${organizationId}, ${email}, ${input.role}, ${tokenSha256},
          now() + (${input.expiresInHours}::text || ' hours')::interval, ${subject}
        ) returning id, invitee_email, role, status, expires_at, invited_by_subject,
          accepted_by_subject, created_at, updated_at, accepted_at, revoked_at
      `;
      const invitation = rows[0];
      if (!invitation) throw new ApiError(500, "INVITATION_CREATE_FAILED", "The invitation could not be created");
      await writeAudit(transaction, organizationId, subject, "invitation.created", "organization_invitation", invitation.id, {
        inviteeEmail: email,
        role: input.role,
        expiresInHours: input.expiresInHours,
      });
      return { invitation: mapInvitation(invitation), token };
    });
  }

  async revokeInvitation(organizationId: string, subject: string, invitationId: string) {
    return withOrganizationPermission(this.database, organizationId, subject, "membership:manage", async (transaction) => {
      const rows = await transaction<InvitationRow[]>`
        update app.organization_invitations
        set status = 'revoked', revoked_at = now()
        where organization_id = ${organizationId} and id = ${invitationId} and status = 'pending'
        returning id, invitee_email, role, status, expires_at, invited_by_subject,
          accepted_by_subject, created_at, updated_at, accepted_at, revoked_at
      `;
      const invitation = rows[0];
      if (!invitation) throw new ApiError(409, "INVITATION_NOT_PENDING", "Only a pending invitation can be revoked");
      await writeAudit(transaction, organizationId, subject, "invitation.revoked", "organization_invitation", invitationId, {
        inviteeEmail: invitation.invitee_email,
      });
      return mapInvitation(invitation);
    });
  }

  async acceptInvitation(organizationId: string, subject: string, token: string) {
    return withTenantTransaction(this.database, organizationId, async (transaction) => {
      const rows = await transaction<InvitationTokenRow[]>`
        select id, invitee_email, role, status, token_sha256, expires_at,
          invited_by_subject, accepted_by_subject, created_at, updated_at,
          accepted_at, revoked_at
        from app.organization_invitations
        where organization_id = ${organizationId} and token_sha256 = ${hashToken(token)}
        for update
      `;
      const invitation = rows[0];
      if (!invitation) throw new ApiError(404, "INVITATION_NOT_FOUND", "The invitation token is invalid");
      if (invitation.status !== "pending") throw new ApiError(409, "INVITATION_NOT_PENDING", "The invitation is no longer pending");
      if (invitation.expires_at <= new Date()) {
        await transaction`update app.organization_invitations set status = 'expired' where id = ${invitation.id}`;
        throw new ApiError(409, "INVITATION_EXPIRED", "The invitation has expired");
      }
      const existing = await transaction<{ id: string }[]>`
        select id from app.organization_memberships
        where organization_id = ${organizationId} and user_subject = ${subject}
      `;
      if (existing[0]) throw new ApiError(409, "MEMBERSHIP_ALREADY_EXISTS", "This identity is already a member");
      const memberships = await transaction<MembershipRow[]>`
        insert into app.organization_memberships (organization_id, user_subject, role)
        values (${organizationId}, ${subject}, ${invitation.role})
        returning id, user_subject, role, created_at, updated_at
      `;
      await transaction`
        update app.organization_invitations set
          status = 'accepted', accepted_by_subject = ${subject}, accepted_at = now()
        where id = ${invitation.id}
      `;
      await writeAudit(transaction, organizationId, subject, "invitation.accepted", "organization_invitation", invitation.id, {
        inviteeEmail: invitation.invitee_email,
        role: invitation.role,
      });
      return mapMembership(memberships[0]!);
    });
  }
}

async function lockMembership(transaction: TenantTransaction, organizationId: string, membershipId: string) {
  const rows = await transaction<MembershipRow[]>`
    select id, user_subject, role, created_at, updated_at
    from app.organization_memberships
    where organization_id = ${organizationId} and id = ${membershipId}
    for update
  `;
  if (!rows[0]) throw new ApiError(404, "MEMBERSHIP_NOT_FOUND", "The membership does not exist");
  return rows[0];
}

async function expireInvitations(transaction: TenantTransaction, organizationId: string): Promise<void> {
  await transaction`
    update app.organization_invitations set status = 'expired'
    where organization_id = ${organizationId} and status = 'pending' and expires_at <= now()
  `;
}

async function writeAudit(
  transaction: TenantTransaction,
  organizationId: string,
  subject: string,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Readonly<Record<string, string | number | boolean | null>>,
): Promise<void> {
  await transaction`
    insert into app.audit_events (organization_id, actor_subject, action, entity_type, entity_id, metadata)
    values (${organizationId}, ${subject}, ${action}, ${entityType}, ${entityId}, ${transaction.json(metadata)})
  `;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function mapMembership(row: MembershipRow) {
  return {
    id: row.id,
    userSubject: row.user_subject,
    role: row.role,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapInvitation(row: InvitationRow) {
  return {
    id: row.id,
    email: row.invitee_email,
    role: row.role,
    status: row.status,
    expiresAt: row.expires_at.toISOString(),
    invitedBySubject: row.invited_by_subject,
    acceptedBySubject: row.accepted_by_subject,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    acceptedAt: row.accepted_at?.toISOString() ?? null,
    revokedAt: row.revoked_at?.toISOString() ?? null,
  };
}
