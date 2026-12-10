import { randomUUID } from 'node:crypto';
import { MongoClient, type Db } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditEvent } from '../../src/domain/audit-event.js';
import { ensureIndexes } from '../../src/infrastructure/mongo/mongo.js';
import { MongoAuditEventStore } from '../../src/infrastructure/mongo/mongo-audit-event.store.js';
import { MongoOutbox } from '../../src/infrastructure/mongo/mongo-outbox.js';
import { MongoTimelineReadModel } from '../../src/infrastructure/mongo/mongo-timeline.read-model.js';
import { anEvent } from '../support/fixtures.js';

/** Runs against a real MongoDB when MONGO_URL is set (CI and docker compose). */
describe.skipIf(!process.env.MONGO_URL)('MongoDB adapters (integration)', () => {
  let client: MongoClient;
  let db: Db;

  beforeAll(async () => {
    client = await MongoClient.connect(process.env.MONGO_URL!);
    db = client.db(`audit_test_${randomUUID().slice(0, 8)}`);
    await ensureIndexes(db);
  });

  afterAll(async () => {
    await db.dropDatabase();
    await client.close();
  });

  it('appends an event once (unique _id = eventId)', async () => {
    const store = new MongoAuditEventStore(db);
    const event = AuditEvent.parse(anEvent());
    expect(await store.append(event)).toBe('inserted');
    expect(await store.append(event)).toBe('duplicate');
  });

  it('leases outbox messages to a single relay at a time', async () => {
    const outbox = new MongoOutbox(db);
    const now = new Date();
    const event = anEvent();
    expect(await outbox.add({ id: event.eventId, payload: event }, now)).toBe(true);
    expect(await outbox.add({ id: event.eventId, payload: event }, now)).toBe(false);

    const [a, b] = await Promise.all([
      outbox.claim(10, 30_000, now),
      outbox.claim(10, 30_000, now),
    ]);
    expect(a.length + b.length).toBe(1);

    await outbox.markPublished(event.eventId, now);
    expect(await outbox.claim(10, 30_000, new Date(now.getTime() + 60_000))).toHaveLength(0);
  });

  it('pages the timeline newest first with a stable keyset', async () => {
    const readModel = new MongoTimelineReadModel(db);
    const base = {
      tenantId: 't1',
      entityType: 'contact',
      entityId: 'x',
      action: 'contact.updated',
      actor: { type: 'user', id: 'u' },
      changedFields: [],
    };
    const at = new Date('2026-11-20T10:00:00Z');
    // Two entries with the same timestamp exercise the eventId tie-breaker.
    for (const [eventId, minutes] of [
      ['a', 0],
      ['b', 0],
      ['c', 5],
    ] as const) {
      await readModel.upsert({
        ...base,
        eventId,
        occurredAt: new Date(at.getTime() + minutes * 60_000),
      });
    }

    const page1 = await readModel.findPage({
      tenantId: 't1',
      entityType: 'contact',
      entityId: 'x',
      limit: 2,
    });
    expect(page1.items.map((i) => i.eventId)).toEqual(['c', 'b']);
    expect(page1.hasMore).toBe(true);

    const last = page1.items[1]!;
    const page2 = await readModel.findPage({
      tenantId: 't1',
      entityType: 'contact',
      entityId: 'x',
      limit: 2,
      after: { occurredAt: last.occurredAt, eventId: last.eventId },
    });
    expect(page2.items.map((i) => i.eventId)).toEqual(['a']);
    expect(page2.hasMore).toBe(false);
  });
});
