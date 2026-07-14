import { ZodError } from "zod";

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function normalizeApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;

  if (error instanceof ZodError) {
    return new ApiError(400, "VALIDATION_ERROR", "The request is invalid", error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    })));
  }

  if (isDatabaseError(error, "23505")) {
    return new ApiError(409, "RESOURCE_CONFLICT", "A resource with the same identity already exists");
  }

  if (isDatabaseError(error, "23503")) {
    return new ApiError(400, "INVALID_REFERENCE", "A referenced resource does not exist");
  }

  return new ApiError(500, "INTERNAL_ERROR", "An unexpected error occurred");
}

function isDatabaseError(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}
