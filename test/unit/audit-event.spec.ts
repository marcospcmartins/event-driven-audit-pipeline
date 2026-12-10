import { describe, expect, it } from 'vitest';
import { AuditEvent } from '../../src/domain/audit-event.js';
import { InvalidAuditEventError } from '../../src/domain/errors.js';
import { anEvent } from '../support/fixtures.js';

describe('AuditEvent', () => {
  it('parses a valid event and applies defaults', () => {
    const { changes: _changes, metadata: _metadata, ...minimal } = anEvent();
    const event = AuditEvent.parse(minimal);

    expect(event.action).toBe('contact.updated');
    expect(event.changedFields).toEqual([]);
    expect(event.toJSON().metadata).toEqual({});
  });

  it('rejects an action that is not dotted lowercase', () => {
    expect(() => AuditEvent.parse(anEvent({ action: 'UpdateContact' }))).toThrow(
      InvalidAuditEventError,
    );
  });

  it('lists every invalid field in the error', () => {
    try {
      AuditEvent.parse({ ...anEvent(), eventId: 'not-a-uuid', tenantId: '' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidAuditEventError);
      const issues = (error as InvalidAuditEventError).issues.join(' ');
      expect(issues).toContain('eventId');
      expect(issues).toContain('tenantId');
    }
  });

  it('is immutable', () => {
    const event = AuditEvent.parse(anEvent());
    const json = event.toJSON();
    json.action = 'contact.deleted';
    expect(event.action).toBe('contact.updated');
  });
});
