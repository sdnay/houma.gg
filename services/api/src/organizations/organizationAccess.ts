import { ApiError } from "../errors/apiError";
import {
  hasPermission,
  organizationRoles,
  type OrganizationRole,
  type Permission,
} from "../auth/rbac";
import type { DatabaseClient } from "../database/client";
import { withTenantTransaction, type TenantTransaction } from "../database/tenantTransaction";

interface MembershipRow {
  readonly role: string;
}

export function withOrganizationPermission<T>(
  database: DatabaseClient,
  organizationId: string,
  subject: string,
  permission: Permission,
  operation: (transaction: TenantTransaction, role: OrganizationRole) => Promise<T>,
): Promise<T> {
  return withTenantTransaction(database, organizationId, async (transaction) => {
    const membership = await transaction<MembershipRow[]>`
      select role
      from app.organization_memberships
      where organization_id = ${organizationId} and user_subject = ${subject}
    `;
    const role = parseOrganizationRole(membership[0]?.role);

    if (!role || !hasPermission(role, permission)) {
      throw new ApiError(403, "PERMISSION_DENIED", "You do not have permission to perform this action");
    }

    return operation(transaction, role);
  });
}

function parseOrganizationRole(value: string | undefined): OrganizationRole | null {
  return value && organizationRoles.includes(value as OrganizationRole) ? value as OrganizationRole : null;
}
