import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
} from "jose";
import { beforeAll, describe, expect, it } from "vitest";

import { IdentityVerificationError } from "./identity";
import { createOidcIdentityVerifier } from "./oidc";

const issuer = "https://identity.example.test/";
const audience = "lol-intelligence-api";
let verifier: ReturnType<typeof createOidcIdentityVerifier>;
let privateKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];

beforeAll(async () => {
  const keys = await generateKeyPair("RS256");
  privateKey = keys.privateKey;
  const publicJwk = await exportJWK(keys.publicKey);
  publicJwk.kid = "test-key";
  const keySet = createLocalJWKSet({ keys: [publicJwk] });

  verifier = createOidcIdentityVerifier({
    issuer,
    audience: [audience],
    jwksUrl: "https://unused.example.test/jwks.json",
  }, keySet);
});

async function signToken(subject: string, tokenAudience = audience): Promise<string> {
  return new SignJWT({ scope: "openid" })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer(issuer)
    .setAudience(tokenAudience)
    .setSubject(subject)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
}

describe("OIDC identity verification", () => {
  it("accepts a signed token with the configured issuer and audience", async () => {
    const identity = await verifier.verify(await signToken("user-123"));

    expect(identity).toEqual({ subject: "user-123", issuer });
  });

  it("rejects a token for another audience", async () => {
    await expect(verifier.verify(await signToken("user-123", "another-api")))
      .rejects.toBeInstanceOf(IdentityVerificationError);
  });
});
