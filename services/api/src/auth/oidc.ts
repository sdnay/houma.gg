import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTVerifyGetKey,
} from "jose";

import {
  IdentityVerificationError,
  type AuthenticatedIdentity,
  type IdentityVerifier,
} from "./identity";

export interface OidcConfiguration {
  readonly issuer: string;
  readonly audience: readonly string[];
  readonly jwksUrl: string;
}

export function createOidcIdentityVerifier(
  configuration: OidcConfiguration,
  keyResolver: JWTVerifyGetKey = createRemoteJWKSet(new URL(configuration.jwksUrl)),
): IdentityVerifier {
  return {
    async verify(accessToken: string): Promise<AuthenticatedIdentity> {
      try {
        const { payload } = await jwtVerify(accessToken, keyResolver, {
          issuer: configuration.issuer,
          audience: [...configuration.audience],
          algorithms: ["RS256", "ES256"],
        });

        if (!payload.sub) throw new IdentityVerificationError();

        return {
          subject: payload.sub,
          issuer: configuration.issuer,
        };
      } catch {
        throw new IdentityVerificationError();
      }
    },
  };
}
