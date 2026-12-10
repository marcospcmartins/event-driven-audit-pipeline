/**
 * Opaque cursor for keyset pagination: (occurredAt, eventId) of the last item.
 * Keyset pagination stays fast on deep pages, unlike skip/offset.
 */
export class InvalidCursorError extends Error {
  constructor() {
    super('Invalid cursor');
    this.name = 'InvalidCursorError';
  }
}

export function encodeCursor(position: { occurredAt: Date; eventId: string }): string {
  return Buffer.from(`${position.occurredAt.toISOString()}|${position.eventId}`).toString(
    'base64url',
  );
}

export function decodeCursor(cursor: string): { occurredAt: Date; eventId: string } {
  const [iso, eventId] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const occurredAt = new Date(iso ?? '');
  if (!eventId || Number.isNaN(occurredAt.getTime())) {
    throw new InvalidCursorError();
  }
  return { occurredAt, eventId };
}
