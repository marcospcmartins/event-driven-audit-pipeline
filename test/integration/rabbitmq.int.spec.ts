import { connect, type ChannelModel, type ConfirmChannel, type Message } from 'amqplib';
import type { CommandBus } from '@nestjs/cqrs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditEventConsumer } from '../../src/infrastructure/messaging/audit-event.consumer.js';
import { RabbitMqEventPublisher } from '../../src/infrastructure/messaging/rabbitmq.publisher.js';
import { assertTopology, TOPOLOGY } from '../../src/infrastructure/messaging/topology.js';
import { anEvent } from '../support/fixtures.js';

/** Runs against a real RabbitMQ when AMQP_URL is set (CI and docker compose). */
describe.skipIf(!process.env.AMQP_URL)('RabbitMQ topology and retry flow (integration)', () => {
  const retry = { maxAttempts: 3, baseDelayMs: 200 };
  let connection: ChannelModel;
  let channel: ConfirmChannel;

  beforeAll(async () => {
    connection = await connect(process.env.AMQP_URL!);
    channel = await connection.createConfirmChannel();
    await assertTopology(channel, retry);
    await channel.purgeQueue(TOPOLOGY.ingestionQueue);
    await channel.purgeQueue(TOPOLOGY.deadLetterQueue);
  });

  afterAll(async () => {
    await connection.close();
  });

  async function nextMessage(queue: string, timeoutMs = 5_000): Promise<Message> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const message = await channel.get(queue, { noAck: false });
      if (message) return message;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`no message on ${queue} within ${timeoutMs}ms`);
  }

  it('publishes with confirms and routes to the ingestion queue', async () => {
    const event = anEvent();
    await new RabbitMqEventPublisher(channel).publish(event);

    const message = await nextMessage(TOPOLOGY.ingestionQueue);
    expect(message.properties.messageId).toBe(event.eventId);
    channel.ack(message);
  });

  it('retries through the TTL queue and finally dead-letters', async () => {
    const failing = {
      execute: async () => {
        throw new Error('db down');
      },
    } as unknown as CommandBus;
    const consumer = new AuditEventConsumer(channel, failing, { ...retry, prefetch: 1 });
    const event = anEvent();
    await new RabbitMqEventPublisher(channel).publish(event);

    for (let attempt = 1; attempt <= retry.maxAttempts; attempt++) {
      const message = await nextMessage(TOPOLOGY.ingestionQueue);
      expect(Number(message.properties.headers?.['x-attempt'] ?? 1)).toBe(attempt);
      await consumer.handle(message);
    }

    const dead = await nextMessage(TOPOLOGY.deadLetterQueue);
    expect(dead.properties.messageId).toBe(event.eventId);
    expect(String(dead.properties.headers?.['x-failure-reason'])).toContain(
      'gave up after 3 attempts',
    );
    channel.ack(dead);
  });
});
