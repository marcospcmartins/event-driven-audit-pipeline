import { randomUUID } from 'node:crypto';
import type { AuditEventProps } from '../../src/domain/audit-event.js';

export function anEvent(overrides: Partial<AuditEventProps> = {}): AuditEventProps {
  return {
    eventId: randomUUID(),
    schemaVersion: 1,
    tenantId: 'acme',
    occurredAt: '2026-11-20T14:00:00.000Z',
    actor: { type: 'user', id: 'agent-42' },
    action: 'contact.updated',
    entity: { type: 'contact', id: 'c-1001' },
    changes: [{ field: 'email', from: 'old@acme.io', to: 'new@acme.io' }],
    metadata: { source: 'crm-ui' },
    ...overrides,
  };
}
