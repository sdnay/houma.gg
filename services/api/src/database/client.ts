import postgres from "postgres";

export type DatabaseClient = ReturnType<typeof postgres>;

export function createDatabaseClient(databaseUrl: string, maxConnections: number): DatabaseClient {
  return postgres(databaseUrl, {
    max: maxConnections,
    idle_timeout: 20,
    connect_timeout: 5,
    prepare: false,
    transform: {
      undefined: null,
    },
  });
}

export function createDatabaseReadinessProbe(database: DatabaseClient) {
  return async (): Promise<void> => {
    const result = await database<{ ok: number }[]>`select 1 as ok`;

    if (result[0]?.ok !== 1) {
      throw new Error("Database readiness query returned an unexpected result");
    }
  };
}
