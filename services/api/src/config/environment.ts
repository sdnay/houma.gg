import { z } from "zod";

const logLevels = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_HOST: z.string().min(1).default("127.0.0.1"),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(4100),
  LOG_LEVEL: z.enum(logLevels).default("info"),
  DATABASE_URL: z.string().min(1),
  DATABASE_MAX_CONNECTIONS: z.coerce.number().int().min(1).max(50).default(10),
  CORS_ORIGINS: z.string().default("http://127.0.0.1:4173"),
  OIDC_ISSUER: z.string().url().optional(),
  OIDC_AUDIENCE: z.string().min(1).optional(),
  OIDC_JWKS_URL: z.string().url().optional(),
}).superRefine((environment, context) => {
  const oidcValues = [environment.OIDC_ISSUER, environment.OIDC_AUDIENCE, environment.OIDC_JWKS_URL];
  const configuredValues = oidcValues.filter(Boolean).length;

  if (configuredValues !== 0 && configuredValues !== oidcValues.length) {
    context.addIssue({
      code: "custom",
      message: "OIDC_ISSUER, OIDC_AUDIENCE and OIDC_JWKS_URL must be configured together",
      path: ["OIDC_ISSUER"],
    });
  }
});

export interface AppEnvironment {
  readonly nodeEnv: "development" | "test" | "production";
  readonly host: string;
  readonly port: number;
  readonly logLevel: (typeof logLevels)[number];
  readonly databaseUrl: string;
  readonly databaseMaxConnections: number;
  readonly corsOrigins: readonly string[];
  readonly oidc: {
    readonly issuer: string;
    readonly audience: readonly string[];
    readonly jwksUrl: string;
  } | null;
}

export function readEnvironment(source: NodeJS.ProcessEnv = process.env): AppEnvironment {
  const parsed = environmentSchema.parse(source);

  const oidc = parsed.OIDC_ISSUER && parsed.OIDC_AUDIENCE && parsed.OIDC_JWKS_URL
    ? {
        issuer: parsed.OIDC_ISSUER,
        audience: parsed.OIDC_AUDIENCE.split(",").map((value) => value.trim()).filter(Boolean),
        jwksUrl: parsed.OIDC_JWKS_URL,
      }
    : null;

  return {
    nodeEnv: parsed.NODE_ENV,
    host: parsed.API_HOST,
    port: parsed.API_PORT,
    logLevel: parsed.LOG_LEVEL,
    databaseUrl: parsed.DATABASE_URL,
    databaseMaxConnections: parsed.DATABASE_MAX_CONNECTIONS,
    corsOrigins: parsed.CORS_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean),
    oidc,
  };
}
