/**
 * Raised when an event does not satisfy the contract.
 * It is a permanent failure: retrying the same payload will never succeed,
 * so consumers send it straight to the dead-letter queue.
 */
export class InvalidAuditEventError extends Error {
  readonly permanent = true;

  constructor(readonly issues: string[]) {
    super(`Invalid audit event: ${issues.join('; ')}`);
    this.name = 'InvalidAuditEventError';
  }
}

export function isPermanentFailure(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'permanent' in error &&
    (error as { permanent: unknown }).permanent === true
  );
}
