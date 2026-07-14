import { z } from "zod";

import { createDatabaseClient } from "../database/client";

const bootstrapSchema = z.object({
  MIGRATION_DATABASE_URL: z.string().min(1),
  BOOTSTRAP_ORGANIZATION_NAME: z.string().trim().min(2).max(120),
  BOOTSTRAP_ORGANIZATION_SLUG: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  BOOTSTRAP_OWNER_SUBJECT: z.string().trim().min(3).max(255),
});

const input = bootstrapSchema.parse(process.env);
const database = createDatabaseClient(input.MIGRATION_DATABASE_URL, 1);

try {
  const organizationId = await database.begin(async (transaction) => {
    const organizations = await transaction<{ id: string }[]>`
      insert into app.organizations (name, slug)
      values (${input.BOOTSTRAP_ORGANIZATION_NAME}, ${input.BOOTSTRAP_ORGANIZATION_SLUG})
      on conflict (slug) do update set name = excluded.name
      returning id
    `;
    const organization = organizations[0];
    if (!organization) throw new Error("Organization bootstrap failed");

    await transaction`
      insert into app.organization_memberships (organization_id, user_subject, role)
      values (${organization.id}, ${input.BOOTSTRAP_OWNER_SUBJECT}, 'owner')
      on conflict (organization_id, user_subject) do update set role = 'owner'
    `;

    await transaction`
      insert into app.audit_events (
        organization_id,
        actor_subject,
        action,
        entity_type,
        entity_id,
        metadata
      ) values (
        ${organization.id},
        ${input.BOOTSTRAP_OWNER_SUBJECT},
        'organization.bootstrapped',
        'organization',
        ${organization.id},
        ${transaction.json({ slug: input.BOOTSTRAP_ORGANIZATION_SLUG })}
      )
    `;

    return organization.id;
  });

  process.stdout.write(`Organization ready with id ${organizationId}\n`);
} finally {
  await database.end({ timeout: 5 });
}
