import { describe, expect, it } from 'vitest';
import {
  decodeCursor,
  encodeCursor,
  InvalidCursorError,
} from '../../src/application/queries/cursor.js';

describe('cursor', () => {
  it('round-trips a position', () => {
    const position = { occurredAt: new Date('2026-11-20T14:00:00.000Z'), eventId: 'abc' };
    expect(decodeCursor(encodeCursor(position))).toEqual(position);
  });

  it('rejects garbage', () => {
    expect(() => decodeCursor('not-a-cursor')).toThrow(InvalidCursorError);
  });
});
