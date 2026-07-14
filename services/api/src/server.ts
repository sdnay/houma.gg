import { buildApp } from "./app";
import { unavailableIdentityVerifier } from "./auth/identity";
import { createOidcIdentityVerifier } from "./auth/oidc";
import { readEnvironment } from "./config/environment";
import { createDatabaseClient, createDatabaseReadinessProbe } from "./database/client";

const environment = readEnvironment();
const database = createDatabaseClient(environment.databaseUrl, environment.databaseMaxConnections);
const identityVerifier = environment.oidc
  ? createOidcIdentityVerifier(environment.oidc)
  : unavailableIdentityVerifier;
const app = await buildApp({
  readinessProbe: createDatabaseReadinessProbe(database),
  corsOrigins: environment.corsOrigins,
  logger: { level: environment.logLevel },
  database,
  identityVerifier,
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, "Shutting down API");
  await app.close();
  await database.end({ timeout: 5 });
}

process.once("SIGINT", () => {
  void shutdown("SIGINT");
});
process.once("SIGTERM", () => {
  void shutdown("SIGTERM");
});

await app.listen({ host: environment.host, port: environment.port });
