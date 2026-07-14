import { z } from "zod";

import { createDatabaseClient } from "./client";
import { discoverMigrationFiles } from "./migrationFiles";

const migrationEnvironmentSchema = z.object({
  MIGRATION_DATABASE_URL: z.string().min(1),
});

const { MIGRATION_DATABASE_URL: databaseUrl } = migrationEnvironmentSchema.parse(process.env);
const database = createDatabaseClient(databaseUrl, 1);
const migrationsDirectory = new URL("../../migrations/", import.meta.url);

await database`select pg_advisory_lock(hashtext('lol_intelligence_schema_migrations'))`;

try {
  await database.unsafe(`
    create schema if not exists app_meta;
    create table if not exists app_meta.schema_migrations (
      name text primary key,
      checksum text not null,
      applied_at timestamptz not null default now()
    );
  `);

  const migrations = await discoverMigrationFiles(migrationsDirectory);

  for (const migration of migrations) {
    const existing = await database<{ checksum: string }[]>`
      select checksum
      from app_meta.schema_migrations
      where name = ${migration.name}
    `;

    if (existing[0]) {
      if (existing[0].checksum !== migration.checksum) {
        throw new Error(`Checksum mismatch for applied migration ${migration.name}`);
      }
      continue;
    }

    await database.begin(async (transaction) => {
      await transaction.unsafe(migration.sql);
      await transaction`
        insert into app_meta.schema_migrations (name, checksum)
        values (${migration.name}, ${migration.checksum})
      `;
    });

    process.stdout.write(`Applied migration ${migration.name}\n`);
  }
} finally {
  await database`select pg_advisory_unlock(hashtext('lol_intelligence_schema_migrations'))`;
  await database.end({ timeout: 5 });
}
