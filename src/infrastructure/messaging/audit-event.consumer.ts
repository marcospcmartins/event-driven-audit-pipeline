import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import type { ConfirmChannel, Message } from 'amqplib';
import { IngestAuditEventCommand } from '../../application/commands/ingest-audit-event.js';
import { decideOnFailure, type RetryPolicyOptions } from '../../application/retry-policy.js';
import { InvalidAuditEventError } from '../../domain/errors.js';
import { publishConfirmed } from './confirm-publish.js';
import { TOPOLOGY } from './topology.js';

export const CONSUMER_CHANNEL = Symbol('CONSUMER_CHANNEL');
export const CONSUMER_OPTIONS = Symbol('CONSUMER_OPTIONS');

export interface ConsumerOptions extends RetryPolicyOptions {
  prefetch: number;
}

/**
 * Consumes audit events with manual acks (at-least-once).
 * The message is acked only after it was persisted, or after it was safely
 * moved to a retry queue or to the DLQ (publisher confirms on the republish).
 */
@Injectable()
export class AuditEventConsumer implements OnApplicationShutdown {
  private readonly logger = new Logger(AuditEventConsumer.name);
  private consumerTag?: string;

  constructor(
    @Inject(CONSUMER_CHANNEL) private readonly channel: ConfirmChannel,
    @Inject(CommandBus) private readonly commandBus: CommandBus,
    @Inject(CONSUMER_OPTIONS) private readonly options: ConsumerOptions,
  ) {}

  async start(): Promise<void> {
    await this.channel.prefetch(this.options.prefetch);
    const { consumerTag } = await this.channel.consume(
      TOPOLOGY.ingestionQueue,
      (message) => {
        if (message) void this.handle(message);
      },
      { noAck: false },
    );
    this.consumerTag = consumerTag;
    this.logger.log(`consuming ${TOPOLOGY.ingestionQueue} (prefetch ${this.options.prefetch})`);
  }

  async handle(message: Message): Promise<void> {
    const attempt = Number(message.properties.headers?.['x-attempt'] ?? 1);
    try {
      const result = await this.commandBus.execute(
        new IngestAuditEventCommand(parseJson(message.content)),
      );
      this.channel.ack(message);
      this.logger.debug(`event ${message.properties.messageId} ${result}`);
    } catch (error) {
      await this.handleFailure(message, attempt, error);
    }
  }

  private async handleFailure(message: Message, attempt: number, error: unknown) {
    const decision = decideOnFailure(error, attempt, this.options);
    try {
      if (decision.kind === 'retry') {
        await publishConfirmed(
          this.channel,
          TOPOLOGY.retryExchange,
          String(decision.delayMs),
          message.content,
          {
            ...message.properties,
            headers: forwardHeaders(message, { 'x-attempt': decision.attempt }),
          },
        );
        this.logger.warn(
          `event ${message.properties.messageId} failed (attempt ${attempt}), retry in ${decision.delayMs}ms`,
        );
      } else {
        await publishConfirmed(this.channel, TOPOLOGY.deadLetterExchange, '', message.content, {
          ...message.properties,
          headers: forwardHeaders(message, { 'x-failure-reason': decision.reason }),
        });
        this.logger.error(
          `event ${message.properties.messageId} dead-lettered: ${decision.reason}`,
        );
      }
      this.channel.ack(message);
    } catch (republishError) {
      // Could not move the message: give it back to the queue rather than lose it.
      this.logger.error(`could not republish ${message.properties.messageId}`, republishError);
      this.channel.nack(message, false, true);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.consumerTag) await this.channel.cancel(this.consumerTag);
  }
}

/**
 * Keeps our own headers but drops the broker's dead-letter bookkeeping (x-death...),
 * which would otherwise grow on every retry cycle.
 */
function forwardHeaders(message: Message, extra: Record<string, unknown>): Record<string, unknown> {
  const headers: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(message.properties.headers ?? {})) {
    if (
      !key.startsWith('x-death') &&
      !key.startsWith('x-first-death') &&
      !key.startsWith('x-last-death')
    ) {
      headers[key] = value;
    }
  }
  return { ...headers, ...extra };
}

function parseJson(content: Buffer): unknown {
  try {
    return JSON.parse(content.toString('utf8'));
  } catch {
    throw new InvalidAuditEventError(['body is not valid JSON']);
  }
}
