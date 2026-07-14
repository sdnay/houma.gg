import { createDatabaseClient } from "../database/client";
import { evaluateLocalReadiness } from "../operations/localReadiness";

const databaseUrl = process.env.MIGRATION_DATABASE_URL;
const organizationId = process.env.VITE_ORGANIZATION_ID;
const ownerSubject = process.env.BOOTSTRAP_OWNER_SUBJECT;
const database = databaseUrl ? createDatabaseClient(databaseUrl, 1) : null;

try {
  const dependencies = database && organizationId && ownerSubject ? {
    tenantOwnerProbe: async () => {
      const rows = await database<{ ready: boolean }[]>`
        select exists (
          select 1
          from app.organization_memberships
          where organization_id = ${organizationId}
            and user_subject = ${ownerSubject}
            and role = 'owner'
        ) as ready
      `;
      return rows[0]?.ready === true;
    },
  } : {};
  const report = await evaluateLocalReadiness(process.env, dependencies);

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.status === "failed") process.exitCode = 1;
} finally {
  if (database) await database.end({ timeout: 5 });
}
