export interface AuthenticatedIdentity {
  readonly subject: string;
  readonly issuer: string;
}

export interface IdentityVerifier {
  verify(accessToken: string): Promise<AuthenticatedIdentity>;
}

export class IdentityVerificationError extends Error {
  constructor() {
    super("The access token is invalid");
    this.name = "IdentityVerificationError";
  }
}

export class IdentityProviderUnavailableError extends Error {
  constructor() {
    super("OIDC verification is not configured");
    this.name = "IdentityProviderUnavailableError";
  }
}

export const unavailableIdentityVerifier: IdentityVerifier = {
  verify: () => Promise.reject(new IdentityProviderUnavailableError()),
};
