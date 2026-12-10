import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  CLOCK,
  EVENT_PUBLISHER,
  OUTBOX,
  type Clock,
  type EventPublisher,
  type Outbox,
} from './ports.js';

export interface OutboxRelayOptions {
  batchSize: number;
  leaseMs: number;
  baseRetryDelayMs: number;
}

export const OUTBOX_RELAY_OPTIONS = Symbol('OUTBOX_RELAY_OPTIONS');

export interface RelayRunResult {
  published: number;
  failed: number;
}

/**
 * Moves accepted events from the outbox to the broker.
 * A message is marked as published only after the broker confirms it, so a crash
 * can cause a duplicate publish but never a lost event (at-least-once).
 * Consumers are idempotent, which makes the duplicates harmless.
 */
@Injectable()
export class OutboxRelay {
  private readonly logger = new Logger(OutboxRelay.name);

  constructor(
    @Inject(OUTBOX) private readonly outbox: Outbox,
    @Inject(EVENT_PUBLISHER) private readonly publisher: EventPublisher,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(OUTBOX_RELAY_OPTIONS) private readonly options: OutboxRelayOptions,
  ) {}

  async runOnce(): Promise<RelayRunResult> {
    const messages = await this.outbox.claim(
      this.options.batchSize,
      this.options.leaseMs,
      this.clock.now(),
    );

    let published = 0;
    let failed = 0;
    for (const message of messages) {
      try {
        await this.publisher.publish(message.payload);
        await this.outbox.markPublished(message.id, this.clock.now());
        published++;
      } catch (error) {
        failed++;
        const delayMs = Math.min(this.options.baseRetryDelayMs * 2 ** message.attempts, 60_000);
        const reason = error instanceof Error ? error.message : String(error);
        await this.outbox.reschedule(
          message.id,
          new Date(this.clock.now().getTime() + delayMs),
          reason,
        );
        this.logger.warn(`publish failed for ${message.id}, retry in ${delayMs}ms: ${reason}`);
      }
    }
    return { published, failed };
  }
}
