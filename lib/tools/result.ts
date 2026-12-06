import { ApiRequestError } from "@/lib/api";

/**
 * Uniform tool result envelope. Tools never throw for expected failures
 * (bad input, missing records, empty results): they return `ok: false` with a
 * message safe to show to the model and the user, so the agent cannot report
 * an outcome that did not happen.
 */
export type ToolFailure = {
  ok: false;
  code: string;
  message: string;
};

export type ToolResult<T> = ({ ok: true } & T) | ToolFailure;

export function fail(code: string, message: string): ToolFailure {
  return { ok: false, code, message };
}

/** HTTP statuses worth retrying inside a durable step. */
const TRANSIENT_STATUSES = new Set([0, 408, 425, 429, 500, 502, 503, 504]);

export function isTransient(error: unknown): boolean {
  return error instanceof ApiRequestError && TRANSIENT_STATUSES.has(error.status);
}

/**
 * Maps an error to a safe failure. Only status, code and API message are
 * exposed: `details` and raw network errors are dropped because they can carry
 * request URLs, which include the store API access value.
 */
export function toToolFailure(error: unknown): ToolFailure {
  if (error instanceof ApiRequestError) {
    if (error.status === 0) {
      return fail("SERVICE_UNAVAILABLE", "The store service could not be reached.");
    }
    if (error.status === 404) {
      return fail("NOT_FOUND", error.message || "The requested record was not found.");
    }
    if (error.status === 400 || error.status === 422) {
      return fail(error.code ?? "INVALID_REQUEST", error.message || "The request was rejected as invalid.");
    }
    if (error.status >= 500) {
      return fail("SERVICE_ERROR", "The store service returned an error.");
    }
    return fail(error.code ?? "REQUEST_FAILED", error.message || "The store request failed.");
  }
  return fail("UNEXPECTED_ERROR", "An unexpected error occurred.");
}

/**
 * Runs a store call inside a step: transient failures are rethrown so the
 * workflow runtime retries the step; everything else becomes a safe failure.
 */
export async function guarded<T>(
  fn: () => Promise<ToolResult<T>>,
): Promise<ToolResult<T>> {
  try {
    return await fn();
  } catch (error) {
    if (isTransient(error)) throw error;
    return toToolFailure(error);
  }
}
