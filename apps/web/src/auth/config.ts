import type { UserManagerSettings } from "oidc-client-ts";

export interface WebAuthConfig {
  readonly oidc: UserManagerSettings | null;
  readonly organizationId: string | null;
}

const positiveDatabaseId = /^[1-9][0-9]*$/;

export function readWebAuthConfig(environment: ImportMetaEnv = import.meta.env): WebAuthConfig {
  const authority = clean(environment.VITE_OIDC_AUTHORITY);
  const clientId = clean(environment.VITE_OIDC_CLIENT_ID);
  const redirectUri = clean(environment.VITE_OIDC_REDIRECT_URI);
  const organizationId = clean(environment.VITE_ORGANIZATION_ID);
  const configuredOidcValues = [authority, clientId, redirectUri].filter(Boolean).length;

  if (configuredOidcValues !== 0 && configuredOidcValues !== 3) {
    throw new Error("VITE_OIDC_AUTHORITY, VITE_OIDC_CLIENT_ID and VITE_OIDC_REDIRECT_URI must be configured together");
  }
  if (organizationId && !positiveDatabaseId.test(organizationId)) {
    throw new Error("VITE_ORGANIZATION_ID must be a positive database id");
  }

  return {
    organizationId,
    oidc: authority && clientId && redirectUri ? {
      authority,
      client_id: clientId,
      redirect_uri: redirectUri,
      post_logout_redirect_uri: clean(environment.VITE_OIDC_POST_LOGOUT_REDIRECT_URI) ?? new URL(redirectUri).origin,
      response_type: "code",
      scope: clean(environment.VITE_OIDC_SCOPE) ?? "openid profile",
      automaticSilentRenew: true,
      monitorSession: true,
    } : null,
  };
}

function clean(value: string | undefined): string | null {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

export const webAuthConfig = readWebAuthConfig();
