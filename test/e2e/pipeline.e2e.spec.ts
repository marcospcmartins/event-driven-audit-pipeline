import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiModule } from '../../src/app/api.module.js';
import {
  IngestAuditEventCommand,
  IngestAuditEventHandler,
} from '../../src/application/commands/ingest-audit-event.js';
import { OutboxRelay } from '../../src/application/outbox-relay.js';
import { OUTBOX, TIMELINE_READ_MODEL } from '../../src/application/ports.js';
import { TimelineProjector } from '../../src/application/projections/timeline.projector.js';
import { DomainExceptionFilter } from '../../src/infrastructure/http/domain-exception.filter.js';
import { anEvent } from '../support/fixtures.js';
import {
  FakePublisher,
  FixedClock,
  InMemoryAuditEventStore,
  InMemoryOutbox,
  InMemoryTimelineReadModel,
} from '../support/in-memory.js';

/**
 * End-to-end flow with in-memory adapters:
 * HTTP accept -> outbox -> relay -> "broker" -> ingest handler -> timeline query.
 * The same flow runs against real MongoDB and RabbitMQ with docker compose (see README).
 */
describe('audit pipeline (e2e, in-memory adapters)', () => {
  const outbox = new InMemoryOutbox();
  const readModel = new InMemoryTimelineReadModel();
  const store = new InMemoryAuditEventStore();
  const broker = new FakePublisher();
  let app: INestApplication;

  const relay = new OutboxRelay(outbox, broker, new FixedClock(new Date('2030-01-01T00:00:00Z')), {
    batchSize: 100,
    leaseMs: 30_000,
    baseRetryDelayMs: 1000,
  });
  const ingest = new IngestAuditEventHandler(store, new TimelineProjector(readModel));

  /** Plays the role of RabbitMQ + worker: delivers what the relay published. */
  async function drainPipeline(): Promise<void> {
    await relay.runOnce();
    while (broker.published.length > 0) {
      await ingest.execute(new IngestAuditEventCommand(broker.published.shift()));
    }
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ApiModule.withAdapters(
          [],
          [
            { provide: OUTBOX, useValue: outbox },
            { provide: TIMELINE_READ_MODEL, useValue: readModel },
          ],
        ),
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new DomainExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('accepts events, processes them and serves a paginated timeline', async () => {
    const first = anEvent({ occurredAt: '2026-11-20T10:00:00.000Z', action: 'contact.created' });
    const second = anEvent({ occurredAt: '2026-11-20T11:00:00.000Z' });
    const third = anEvent({ occurredAt: '2026-11-20T12:00:00.000Z', action: 'contact.merged' });

    for (const event of [first, second, third]) {
      await request(app.getHttpServer()).post('/v1/audit-events').send(event).expect(202);
    }
    await drainPipeline();

    const url = '/v1/tenants/acme/entities/contact/c-1001/timeline';
    const page1 = await request(app.getHttpServer()).get(url).query({ limit: 2 }).expect(200);
    expect(page1.body.items.map((i: { action: string }) => i.action)).toEqual([
      'contact.merged',
      'contact.updated',
    ]);
    expect(page1.body.nextCursor).toEqual(expect.any(String));

    const page2 = await request(app.getHttpServer())
      .get(url)
      .query({ limit: 2, cursor: page1.body.nextCursor })
      .expect(200);
    expect(page2.body.items.map((i: { action: string }) => i.action)).toEqual(['contact.created']);
    expect(page2.body.nextCursor).toBeNull();
  });

  it('treats a resent event as a duplicate', async () => {
    const event = anEvent();
    await request(app.getHttpServer()).post('/v1/audit-events').send(event).expect(202);
    const again = await request(app.getHttpServer())
      .post('/v1/audit-events')
      .send(event)
      .expect(202);
    expect(again.body).toEqual({ eventId: event.eventId, duplicate: true });
  });

  it('rejects invalid events with 400 and the list of issues', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/audit-events')
      .send({ ...anEvent(), action: 'Bad Action' })
      .expect(400);
    expect(response.body.issues).toEqual([expect.stringContaining('action')]);
  });

  it('rejects an invalid cursor with 400', async () => {
    await request(app.getHttpServer())
      .get('/v1/tenants/acme/entities/contact/c-1001/timeline')
      .query({ cursor: 'garbage' })
      .expect(400);
  });
});
