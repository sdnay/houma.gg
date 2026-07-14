import { ApiError } from "../errors/apiError";

export interface MatchCursor {
  readonly gameCreation: Date;
  readonly matchId: string;
}

export interface TimelineEventCursor {
  readonly frameIndex: number;
  readonly eventIndex: number;
}

const decodedCursorPattern = /^([0-9]{1,16}):([A-Z0-9]+_[0-9]+)$/;
const decodedTimelineCursorPattern = /^([0-9]+):([0-9]+)$/;

export function encodeMatchCursor(cursor: MatchCursor): string {
  return Buffer.from(
    `${cursor.gameCreation.getTime()}:${cursor.matchId}`,
    "utf8",
  ).toString("base64url");
}

export function decodeMatchCursor(cursor: string | undefined): MatchCursor | null {
  if (cursor === undefined) return null;

  const decoded = Buffer.from(cursor, "base64url").toString("utf8");
  const match = decodedCursorPattern.exec(decoded);
  if (!match) throw invalidCursor();

  const timestamp = Number(match[1]);
  if (!Number.isSafeInteger(timestamp)) throw invalidCursor();
  const gameCreation = new Date(timestamp);
  if (Number.isNaN(gameCreation.getTime())) throw invalidCursor();

  return { gameCreation, matchId: match[2]! };
}

export function encodeTimelineEventCursor(cursor: TimelineEventCursor): string {
  return Buffer.from(`${cursor.frameIndex}:${cursor.eventIndex}`, "utf8").toString("base64url");
}

export function decodeTimelineEventCursor(cursor: string | undefined): TimelineEventCursor | null {
  if (cursor === undefined) return null;

  const decoded = Buffer.from(cursor, "base64url").toString("utf8");
  const match = decodedTimelineCursorPattern.exec(decoded);
  if (!match) throw invalidCursor();
  const frameIndex = Number(match[1]);
  const eventIndex = Number(match[2]);
  if (![frameIndex, eventIndex].every(Number.isSafeInteger)) throw invalidCursor();
  return { frameIndex, eventIndex };
}

function invalidCursor(): ApiError {
  return new ApiError(400, "INVALID_CURSOR", "The pagination cursor is invalid");
}
