import type { TransactionSql } from "postgres";

import type { DatabaseClient } from "./client";

export type TenantTransaction = TransactionSql;

export async function withTenantTransaction<T>(
  database: DatabaseClient,
  organizationId: string,
  operation: (transaction: TenantTransaction) => Promise<T>,
): Promise<T> {
  const wrapped = await database.begin(async (transaction) => {
    await transaction`select set_config('app.current_organization_id', ${organizationId}, true)`;
    await transaction.unsafe("set local statement_timeout = '5s'");
    return { value: await operation(transaction) };
  });

  return wrapped.value;
}
