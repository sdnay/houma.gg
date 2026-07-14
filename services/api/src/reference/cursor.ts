import { ApiError } from "../errors/apiError";

export interface PatchCursor {
  readonly major: number;
  readonly minor: number;
  readonly build: number;
  readonly id: string;
}

const decodedCursorPattern = /^([0-9]+):([0-9]+):([0-9]+):([1-9][0-9]*)$/;

export function encodePatchCursor(cursor: PatchCursor): string {
  return Buffer.from(
    `${cursor.major}:${cursor.minor}:${cursor.build}:${cursor.id}`,
    "utf8",
  ).toString("base64url");
}

export function decodePatchCursor(cursor: string | undefined): PatchCursor | null {
  if (cursor === undefined) return null;

  const decoded = Buffer.from(cursor, "base64url").toString("utf8");
  const match = decodedCursorPattern.exec(decoded);
  if (!match) throw invalidCursor();

  const major = Number(match[1]);
  const minor = Number(match[2]);
  const build = Number(match[3]);
  if (![major, minor, build].every(Number.isSafeInteger)) throw invalidCursor();

  return { major, minor, build, id: match[4]! };
}

function invalidCursor(): ApiError {
  return new ApiError(400, "INVALID_CURSOR", "The pagination cursor is invalid");
}
