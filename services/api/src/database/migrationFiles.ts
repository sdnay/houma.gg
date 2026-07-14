import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

const migrationNamePattern = /^\d{4}_[a-z0-9_]+\.sql$/;

export interface MigrationFile {
  readonly name: string;
  readonly checksum: string;
  readonly sql: string;
}

export async function discoverMigrationFiles(directory: URL): Promise<readonly MigrationFile[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const names = entries
    .filter((entry) => entry.isFile() && migrationNamePattern.test(entry.name))
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));

  return Promise.all(names.map(async (name) => {
    const sql = await readFile(new URL(name, directory), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");

    return { name, checksum, sql };
  }));
}
