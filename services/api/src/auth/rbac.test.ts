import { describe, expect, it } from "vitest";

import { AuthorizationError, hasPermission, requirePermission } from "./rbac";

describe("organization RBAC", () => {
  it("allows owners to manage memberships", () => {
    expect(hasPermission("owner", "membership:manage")).toBe(true);
  });

  it("allows analysts to work on drafts but not linked accounts", () => {
    expect(hasPermission("analyst", "draft:manage")).toBe(true);
    expect(hasPermission("analyst", "account:manage")).toBe(false);
  });

  it("throws a typed authorization error", () => {
    expect(() => requirePermission("viewer", "team:manage")).toThrow(AuthorizationError);
  });

  it("separates ingestion requests from source approval", () => {
    expect(hasPermission("analyst", "data:request")).toBe(true);
    expect(hasPermission("analyst", "data:manage")).toBe(false);
    expect(hasPermission("admin", "data:manage")).toBe(true);
    expect(hasPermission("viewer", "data:read")).toBe(false);
  });
});
