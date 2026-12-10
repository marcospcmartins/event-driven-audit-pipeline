import type { Channel } from 'amqplib';
import type { RetryPolicyOptions } from '../../application/retry-policy.js';

/**
 * RabbitMQ topology:
 *
 *   producers ──► [audit.events] (topic) ──#──► (audit.ingestion) quorum queue ──► worker
 *                                                    ▲                │
 *                     TTL expires, back to queue     │                │ transient failure
 *   (audit.ingestion.retry.<delay>ms) ◄── [audit.retry] (direct) ◄────┘
 *                                                                     │ permanent failure / attempts exhausted
 *                                        (audit.ingestion.dlq) ◄── [audit.dlx] (fanout)
 *
 * One retry queue per delay avoids head-of-line blocking: with a single queue and
 * per-message TTL, a long delay at the head would hold back shorter ones.
 */
export const TOPOLOGY = {
  eventsExchange: 'audit.events',
  retryExchange: 'audit.retry',
  deadLetterExchange: 'audit.dlx',
  ingestionQueue: 'audit.ingestion',
  deadLetterQueue: 'audit.ingestion.dlq',
  retryQueue: (delayMs: number) => `audit.ingestion.retry.${delayMs}ms`,
} as const;

/** All delays the retry policy can produce, so their queues exist up front. */
export function retryDelays(options: RetryPolicyOptions): number[] {
  const maxDelayMs = options.maxDelayMs ?? 5 * 60_000;
  const delays = new Set<number>();
  for (let attempt = 1; attempt < options.maxAttempts; attempt++) {
    delays.add(Math.min(options.baseDelayMs * 2 ** (attempt - 1), maxDelayMs));
  }
  return [...delays];
}

/** Idempotent: safe to run on every startup of every instance. */
export async function assertTopology(channel: Channel, retry: RetryPolicyOptions): Promise<void> {
  await channel.assertExchange(TOPOLOGY.eventsExchange, 'topic', { durable: true });
  await channel.assertExchange(TOPOLOGY.retryExchange, 'direct', { durable: true });
  await channel.assertExchange(TOPOLOGY.deadLetterExchange, 'fanout', { durable: true });

  await channel.assertQueue(TOPOLOGY.ingestionQueue, {
    durable: true,
    arguments: {
      'x-queue-type': 'quorum',
      'x-dead-letter-exchange': TOPOLOGY.deadLetterExchange,
    },
  });
  await channel.bindQueue(TOPOLOGY.ingestionQueue, TOPOLOGY.eventsExchange, '#');

  await channel.assertQueue(TOPOLOGY.deadLetterQueue, {
    durable: true,
    arguments: { 'x-queue-type': 'quorum' },
  });
  await channel.bindQueue(TOPOLOGY.deadLetterQueue, TOPOLOGY.deadLetterExchange, '');

  for (const delayMs of retryDelays(retry)) {
    const queue = TOPOLOGY.retryQueue(delayMs);
    await channel.assertQueue(queue, {
      durable: true,
      arguments: {
        'x-message-ttl': delayMs,
        // When the TTL expires the message goes straight back to the ingestion
        // queue (default exchange), not to every subscriber of audit.events.
        'x-dead-letter-exchange': '',
        'x-dead-letter-routing-key': TOPOLOGY.ingestionQueue,
      },
    });
    await channel.bindQueue(queue, TOPOLOGY.retryExchange, String(delayMs));
  }
}
