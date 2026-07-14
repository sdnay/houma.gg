export const organizationRoles = ["owner", "admin", "coach", "analyst", "player", "viewer"] as const;

export type OrganizationRole = (typeof organizationRoles)[number];

export const permissions = [
  "organization:read",
  "organization:update",
  "membership:read",
  "membership:manage",
  "team:read",
  "team:manage",
  "player:read",
  "player:manage",
  "account:read",
  "account:manage",
  "draft:read",
  "draft:manage",
  "report:read",
  "report:manage",
  "data:read",
  "data:request",
  "data:manage",
  "audit:read",
] as const;

export type Permission = (typeof permissions)[number];

const allPermissions = new Set<Permission>(permissions);

const rolePermissions: Readonly<Record<OrganizationRole, ReadonlySet<Permission>>> = {
  owner: allPermissions,
  admin: new Set([
    "organization:read",
    "organization:update",
    "membership:read",
    "membership:manage",
    "team:read",
    "team:manage",
    "player:read",
    "player:manage",
    "account:read",
    "account:manage",
    "draft:read",
    "draft:manage",
    "report:read",
    "report:manage",
    "data:read",
    "data:request",
    "data:manage",
    "audit:read",
  ]),
  coach: new Set([
    "organization:read",
    "membership:read",
    "team:read",
    "team:manage",
    "player:read",
    "player:manage",
    "account:read",
    "draft:read",
    "draft:manage",
    "report:read",
    "report:manage",
    "data:read",
    "data:request",
  ]),
  analyst: new Set([
    "organization:read",
    "team:read",
    "player:read",
    "account:read",
    "draft:read",
    "draft:manage",
    "report:read",
    "report:manage",
    "data:read",
    "data:request",
  ]),
  player: new Set([
    "organization:read",
    "team:read",
    "player:read",
    "draft:read",
    "report:read",
  ]),
  viewer: new Set([
    "organization:read",
    "team:read",
    "player:read",
    "draft:read",
    "report:read",
  ]),
};

export function hasPermission(role: OrganizationRole, permission: Permission): boolean {
  return rolePermissions[role].has(permission);
}

export function requirePermission(role: OrganizationRole, permission: Permission): void {
  if (!hasPermission(role, permission)) {
    throw new AuthorizationError(role, permission);
  }
}

export class AuthorizationError extends Error {
  readonly code = "PERMISSION_DENIED";

  constructor(role: OrganizationRole, permission: Permission) {
    super(`Role ${role} does not have permission ${permission}`);
    this.name = "AuthorizationError";
  }
}
