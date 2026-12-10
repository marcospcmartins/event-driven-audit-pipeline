import { isPermanentFailure } from '../domain/errors.js';

export type FailureDecision =
  { kind: 'retry'; attempt: number; delayMs: number } | { kind: 'dead-letter'; reason: string };

export interface RetryPolicyOptions {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs?: number;
}

/**
 * Decides what to do with a message whose processing failed.
 *
 * - Permanent failures (invalid payload) go straight to the dead-letter queue:
 *   retrying a poison message only wastes capacity.
 * - Transient failures (database or network) are retried with exponential backoff
 *   until `maxAttempts`, then dead-lettered for manual inspection.
 *
 * `attempt` is the number of the attempt that just failed, starting at 1.
 */
export function decideOnFailure(
  error: unknown,
  attempt: number,
  options: RetryPolicyOptions,
): FailureDecision {
  if (isPermanentFailure(error)) {
    return { kind: 'dead-letter', reason: `permanent failure: ${describe(error)}` };
  }

  if (attempt >= options.maxAttempts) {
    return {
      kind: 'dead-letter',
      reason: `gave up after ${attempt} attempts: ${describe(error)}`,
    };
  }

  const maxDelayMs = options.maxDelayMs ?? 5 * 60_000;
  const delayMs = Math.min(options.baseDelayMs * 2 ** (attempt - 1), maxDelayMs);
  return { kind: 'retry', attempt: attempt + 1, delayMs };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
