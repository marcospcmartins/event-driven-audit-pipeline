import { Module, type DynamicModule, type OnApplicationShutdown, Inject } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import type { ChannelModel } from 'amqplib';
import { IngestAuditEventHandler } from '../application/commands/ingest-audit-event.js';
import { OUTBOX_RELAY_OPTIONS, OutboxRelay } from '../application/outbox-relay.js';
import {
  AUDIT_EVENT_STORE,
  CLOCK,
  EVENT_PUBLISHER,
  OUTBOX,
  TIMELINE_READ_MODEL,
  systemClock,
} from '../application/ports.js';
import { TimelineProjector } from '../application/projections/timeline.projector.js';
import type { Env } from '../config/env.js';
import {
  AuditEventConsumer,
  CONSUMER_CHANNEL,
  CONSUMER_OPTIONS,
} from '../infrastructure/messaging/audit-event.consumer.js';
import {
  OutboxRelayScheduler,
  RELAY_INTERVAL_MS,
} from '../infrastructure/messaging/outbox-relay.scheduler.js';
import { connectRabbitMq } from '../infrastructure/messaging/rabbitmq.js';
import {
  PUBLISH_CHANNEL,
  RabbitMqEventPublisher,
} from '../infrastructure/messaging/rabbitmq.publisher.js';
import { assertTopology } from '../infrastructure/messaging/topology.js';
import { MongoAuditEventStore } from '../infrastructure/mongo/mongo-audit-event.store.js';
import { MongoModule } from '../infrastructure/mongo/mongo.module.js';
import { MongoOutbox } from '../infrastructure/mongo/mongo-outbox.js';
import { MongoTimelineReadModel } from '../infrastructure/mongo/mongo-timeline.read-model.js';

const AMQP_CONNECTION = Symbol('AMQP_CONNECTION');

/**
 * Background side: relays the outbox to RabbitMQ and consumes the ingestion queue
 * (append to the event store + update the timeline projection).
 */
@Module({})
export class WorkerModule implements OnApplicationShutdown {
  constructor(@Inject(AMQP_CONNECTION) private readonly connection: ChannelModel) {}

  static forRoot(env: Env): DynamicModule {
    const retry = { maxAttempts: env.MAX_DELIVERY_ATTEMPTS, baseDelayMs: env.RETRY_BASE_DELAY_MS };
    return {
      module: WorkerModule,
      imports: [CqrsModule.forRoot(), MongoModule.forRoot(env.MONGO_URL, env.MONGO_DB)],
      providers: [
        { provide: CLOCK, useValue: systemClock },
        { provide: AUDIT_EVENT_STORE, useClass: MongoAuditEventStore },
        { provide: TIMELINE_READ_MODEL, useClass: MongoTimelineReadModel },
        { provide: OUTBOX, useClass: MongoOutbox },
        { provide: AMQP_CONNECTION, useFactory: () => connectRabbitMq(env.AMQP_URL) },
        {
          provide: PUBLISH_CHANNEL,
          inject: [AMQP_CONNECTION],
          useFactory: async (connection: ChannelModel) => {
            const channel = await connection.createConfirmChannel();
            await assertTopology(channel, retry);
            return channel;
          },
        },
        {
          // Separate channel: a slow consumer must not block publishing.
          provide: CONSUMER_CHANNEL,
          inject: [AMQP_CONNECTION, PUBLISH_CHANNEL],
          useFactory: (connection: ChannelModel) => connection.createConfirmChannel(),
        },
        { provide: EVENT_PUBLISHER, useClass: RabbitMqEventPublisher },
        { provide: CONSUMER_OPTIONS, useValue: { ...retry, prefetch: env.CONSUMER_PREFETCH } },
        {
          provide: OUTBOX_RELAY_OPTIONS,
          useValue: {
            batchSize: env.OUTBOX_BATCH_SIZE,
            leaseMs: env.OUTBOX_LEASE_MS,
            baseRetryDelayMs: env.RETRY_BASE_DELAY_MS,
          },
        },
        { provide: RELAY_INTERVAL_MS, useValue: env.OUTBOX_POLL_INTERVAL_MS },
        TimelineProjector,
        IngestAuditEventHandler,
        OutboxRelay,
        OutboxRelayScheduler,
        AuditEventConsumer,
      ],
    };
  }

  async onApplicationShutdown(): Promise<void> {
    await this.connection.close().catch(() => undefined);
  }
}
