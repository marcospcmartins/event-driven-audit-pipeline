import { beforeEach, describe, expect, it } from 'vitest';
import {
  IngestAuditEventCommand,
  IngestAuditEventHandler,
} from '../../src/application/commands/ingest-audit-event.js';
import { TimelineProjector } from '../../src/application/projections/timeline.projector.js';
import { AuditEvent } from '../../src/domain/audit-event.js';
import { InvalidAuditEventError } from '../../src/domain/errors.js';
import { anEvent } from '../support/fixtures.js';
import { InMemoryAuditEventStore, InMemoryTimelineReadModel } from '../support/in-memory.js';

describe('IngestAuditEventHandler', () => {
  let store: InMemoryAuditEventStore;
  let readModel: InMemoryTimelineReadModel;
  let handler: IngestAuditEventHandler;

  beforeEach(() => {
    store = new InMemoryAuditEventStore();
    readModel = new InMemoryTimelineReadModel();
    handler = new IngestAuditEventHandler(store, new TimelineProjector(readModel));
  });

  it('appends the event and projects it to the timeline', async () => {
    const payload = anEvent();
    await expect(handler.execute(new IngestAuditEventCommand(payload))).resolves.toBe('inserted');
    expect(store.events.has(payload.eventId)).toBe(true);
    expect(readModel.entries.get(payload.eventId)?.changedFields).toEqual(['email']);
  });

  it('is idempotent: a redelivered event is stored once', async () => {
    const payload = anEvent();
    await handler.execute(new IngestAuditEventCommand(payload));
    await expect(handler.execute(new IngestAuditEventCommand(payload))).resolves.toBe('duplicate');
    expect(store.events.size).toBe(1);
    expect(readModel.entries.size).toBe(1);
  });

  it('repairs the projection on redelivery after a crash between append and project', async () => {
    const payload = anEvent();
    await store.append(AuditEvent.parse(payload));
    expect(readModel.entries.size).toBe(0); // simulated crash: stored but not projected

    await handler.execute(new IngestAuditEventCommand(payload));
    expect(readModel.entries.has(payload.eventId)).toBe(true);
  });

  it('rejects invalid payloads with a permanent error', async () => {
    await expect(
      handler.execute(new IngestAuditEventCommand({ hello: 'world' })),
    ).rejects.toBeInstanceOf(InvalidAuditEventError);
  });
});
