import { describe, expect, it } from 'vitest';
import { decideOnFailure } from '../../src/application/retry-policy.js';
import { InvalidAuditEventError } from '../../src/domain/errors.js';
import { retryDelays } from '../../src/infrastructure/messaging/topology.js';

const options = { maxAttempts: 5, baseDelayMs: 1000 };

describe('decideOnFailure', () => {
  it('dead-letters permanent failures immediately', () => {
    const decision = decideOnFailure(new InvalidAuditEventError(['bad']), 1, options);
    expect(decision.kind).toBe('dead-letter');
  });

  it('retries transient failures with exponential backoff', () => {
    const delays = [1, 2, 3, 4].map((attempt) =>
      decideOnFailure(new Error('timeout'), attempt, options),
    );
    expect(delays).toEqual([
      { kind: 'retry', attempt: 2, delayMs: 1000 },
      { kind: 'retry', attempt: 3, delayMs: 2000 },
      { kind: 'retry', attempt: 4, delayMs: 4000 },
      { kind: 'retry', attempt: 5, delayMs: 8000 },
    ]);
  });

  it('dead-letters when attempts are exhausted', () => {
    const decision = decideOnFailure(new Error('timeout'), 5, options);
    expect(decision).toMatchObject({ kind: 'dead-letter' });
  });

  it('caps the delay', () => {
    const decision = decideOnFailure(new Error('x'), 10, {
      ...options,
      maxAttempts: 20,
      maxDelayMs: 30_000,
    });
    expect(decision).toEqual({ kind: 'retry', attempt: 11, delayMs: 30_000 });
  });

  it('declares one retry queue for every delay the policy can produce', () => {
    const produced = new Set<number>();
    for (let attempt = 1; attempt < options.maxAttempts; attempt++) {
      const d = decideOnFailure(new Error('x'), attempt, options);
      if (d.kind === 'retry') produced.add(d.delayMs);
    }
    expect(new Set(retryDelays(options))).toEqual(produced);
  });
});
