import type { FastifyRequest } from "fastify";

import { ApiError } from "../errors/apiError";
import {
  IdentityProviderUnavailableError,
  IdentityVerificationError,
  type AuthenticatedIdentity,
  type IdentityVerifier,
} from "./identity";

declare module "fastify" {
  interface FastifyRequest {
    identity: AuthenticatedIdentity | null;
  }
}

export function createAuthenticationHook(identityVerifier: IdentityVerifier) {
  return async (request: FastifyRequest): Promise<void> => {
    const accessToken = readBearerToken(request.headers.authorization);

    try {
      request.identity = await identityVerifier.verify(accessToken);
    } catch (error) {
      if (error instanceof IdentityProviderUnavailableError) {
        throw new ApiError(503, "AUTHENTICATION_UNAVAILABLE", "Authentication is not configured");
      }
      if (error instanceof IdentityVerificationError) {
        throw new ApiError(401, "INVALID_ACCESS_TOKEN", "The access token is invalid");
      }
      throw error;
    }
  };
}

export function requireIdentity(request: FastifyRequest): AuthenticatedIdentity {
  if (!request.identity) {
    throw new ApiError(401, "AUTHENTICATION_REQUIRED", "Authentication is required");
  }
  return request.identity;
}

function readBearerToken(authorization: string | undefined): string {
  if (!authorization) {
    throw new ApiError(401, "AUTHENTICATION_REQUIRED", "A bearer token is required");
  }

  const [scheme, token, extra] = authorization.split(" ");
  if (scheme !== "Bearer" || !token || extra) {
    throw new ApiError(401, "INVALID_AUTHORIZATION_HEADER", "The authorization header must use Bearer authentication");
  }

  return token;
}
