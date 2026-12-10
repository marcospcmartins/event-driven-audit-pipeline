import type { CommandBus } from '@nestjs/cqrs';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { describe, expect, it, vi } from 'vitest';
import { InvalidAuditEventError } from '../../src/domain/errors.js';
import { AuditEventConsumer } from '../../src/infrastructure/messaging/audit-event.consumer.js';
import { TOPOLOGY } from '../../src/infrastructure/messaging/topology.js';
import { anEvent } from '../support/fixtures.js';

function fakeChannel(confirmOk = true) {
  const published: { exchange: string; routingKey: string; headers: Record<string, unknown> }[] =
    [];
  const channel = {
    ack: vi.fn(),
    nack: vi.fn(),
    publish: vi.fn((exchange, routingKey, _content, options, callback) => {
      published.push({ exchange, routingKey, headers: options.headers });
      callback(confirmOk ? null : new Error('nack'));
      return true;
    }),
  };
  return { channel: channel as unknown as ConfirmChannel & typeof channel, published };
}

function message(payload: unknown, attempt?: number): ConsumeMessage {
  return {
    content: Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload)),
    fields: {} as ConsumeMessage['fields'],
    properties: {
      messageId: 'm-1',
      headers: attempt ? { 'x-attempt': attempt } : {},
    } as unknown as ConsumeMessage['properties'],
  };
}

const options = { maxAttempts: 3, baseDelayMs: 1000, prefetch: 10 };

function consumerWith(execute: () => Promise<unknown>, confirmOk = true) {
  const { channel, published } = fakeChannel(confirmOk);
  const bus = { execute: vi.fn(execute) } as unknown as CommandBus;
  return { consumer: new AuditEventConsumer(channel, bus, options), channel, published };
}

describe('AuditEventConsumer', () => {
  it('acks after successful processing', async () => {
    const { consumer, channel, published } = consumerWith(async () => 'inserted');
    await consumer.handle(message(anEvent()));
    expect(channel.ack).toHaveBeenCalledOnce();
    expect(published).toHaveLength(0);
  });

  it('sends a transient failure to the matching retry queue and acks the original', async () => {
    const { consumer, channel, published } = consumerWith(async () => {
      throw new Error('mongo timeout');
    });
    await consumer.handle(message(anEvent(), 1));
    expect(published).toEqual([
      { exchange: TOPOLOGY.retryExchange, routingKey: '1000', headers: { 'x-attempt': 2 } },
    ]);
    expect(channel.ack).toHaveBeenCalledOnce();
  });

  it('dead-letters after the last attempt', async () => {
    const { consumer, published } = consumerWith(async () => {
      throw new Error('mongo timeout');
    });
    await consumer.handle(message(anEvent(), 3));
    expect(published[0]?.exchange).toBe(TOPOLOGY.deadLetterExchange);
    expect(String(published[0]?.headers['x-failure-reason'])).toContain('gave up after 3 attempts');
  });

  it('dead-letters malformed JSON without retrying', async () => {
    const { consumer, published } = consumerWith(async () => {
      throw new InvalidAuditEventError(['never reached']);
    });
    await consumer.handle(message('{not json'));
    expect(published[0]?.exchange).toBe(TOPOLOGY.deadLetterExchange);
  });

  it('requeues the original when the republish is not confirmed', async () => {
    const { consumer, channel } = consumerWith(async () => {
      throw new Error('mongo timeout');
    }, false);
    await consumer.handle(message(anEvent(), 1));
    expect(channel.ack).not.toHaveBeenCalled();
    expect(channel.nack).toHaveBeenCalledWith(expect.anything(), false, true);
  });
});
