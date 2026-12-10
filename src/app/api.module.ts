import { Module, type DynamicModule, type Provider } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { AcceptAuditEventHandler } from '../application/commands/accept-audit-event.js';
import { CLOCK, OUTBOX, TIMELINE_READ_MODEL, systemClock } from '../application/ports.js';
import { GetEntityTimelineHandler } from '../application/queries/get-entity-timeline.js';
import type { Env } from '../config/env.js';
import { AuditEventsController } from '../infrastructure/http/audit-events.controller.js';
import { HealthController } from '../infrastructure/http/health.controller.js';
import { TimelineController } from '../infrastructure/http/timeline.controller.js';
import { MongoModule } from '../infrastructure/mongo/mongo.module.js';
import { MongoOutbox } from '../infrastructure/mongo/mongo-outbox.js';
import { MongoTimelineReadModel } from '../infrastructure/mongo/mongo-timeline.read-model.js';

/**
 * HTTP side: accepts events (write path, via outbox) and serves the timeline (read path).
 * It does not talk to RabbitMQ, so it keeps accepting events during a broker outage.
 */
@Module({})
export class ApiModule {
  static forRoot(env: Env): DynamicModule {
    return ApiModule.withAdapters(
      [MongoModule.forRoot(env.MONGO_URL, env.MONGO_DB)],
      [
        { provide: OUTBOX, useClass: MongoOutbox },
        { provide: TIMELINE_READ_MODEL, useClass: MongoTimelineReadModel },
      ],
    );
  }

  /** Lets tests plug in-memory adapters into the exact same wiring. */
  static withAdapters(imports: DynamicModule[], adapters: Provider[]): DynamicModule {
    return {
      module: ApiModule,
      imports: [CqrsModule.forRoot(), ...imports],
      controllers: [AuditEventsController, TimelineController, HealthController],
      providers: [
        { provide: CLOCK, useValue: systemClock },
        ...adapters,
        AcceptAuditEventHandler,
        GetEntityTimelineHandler,
      ],
    };
  }
}
