import { beforeEach, describe, expect, it } from 'vitest';
import { OutboxRelay } from '../../src/application/outbox-relay.js';
import { anEvent } from '../support/fixtures.js';
import { FakePublisher, FixedClock, InMemoryOutbox } from '../support/in-memory.js';

describe('OutboxRelay', () => {
  let outbox: InMemoryOutbox;
  let publisher: FakePublisher;
  let clock: FixedClock;
  let relay: OutboxRelay;

  beforeEach(() => {
    outbox = new InMemoryOutbox();
    publisher = new FakePublisher();
    clock = new FixedClock(new Date('2026-12-01T10:00:00Z'));
    relay = new OutboxRelay(outbox, publisher, clock, {
      batchSize: 10,
      leaseMs: 30_000,
      baseRetryDelayMs: 1000,
    });
  });

  it('publishes pending messages and marks them as published', async () => {
    const event = anEvent();
    await outbox.add({ id: event.eventId, payload: event }, clock.now());

    await expect(relay.runOnce()).resolves.toEqual({ published: 1, failed: 0 });
    expect(publisher.published).toEqual([event]);
    expect(outbox.messages.get(event.eventId)?.status).toBe('published');

    await expect(relay.runOnce()).resolves.toEqual({ published: 0, failed: 0 });
  });

  it('keeps the message and backs off while the broker is down', async () => {
    const event = anEvent();
    await outbox.add({ id: event.eventId, payload: event }, clock.now());
    publisher.down = true;

    await expect(relay.runOnce()).resolves.toEqual({ published: 0, failed: 1 });
    expect(outbox.messages.get(event.eventId)?.status).toBe('pending');

    publisher.down = false;
    await expect(relay.runOnce()).resolves.toEqual({ published: 0, failed: 0 }); // still backing off

    clock.advance(2_000);
    await expect(relay.runOnce()).resolves.toEqual({ published: 1, failed: 0 });
  });

  it('does not hand the same message to two relays while the lease is valid', async () => {
    const event = anEvent();
    await outbox.add({ id: event.eventId, payload: event }, clock.now());

    const first = await outbox.claim(10, 30_000, clock.now());
    const second = await outbox.claim(10, 30_000, clock.now());
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(0);

    clock.advance(31_000); // lease expired: the relay that held it is presumed dead
    expect(await outbox.claim(10, 30_000, clock.now())).toHaveLength(1);
  });
});
