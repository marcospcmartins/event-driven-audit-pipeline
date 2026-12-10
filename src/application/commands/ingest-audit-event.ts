import { Inject } from '@nestjs/common';
import { CommandHandler, Command, type ICommandHandler } from '@nestjs/cqrs';
import { AuditEvent } from '../../domain/audit-event.js';
import { AUDIT_EVENT_STORE, type AppendResult, type AuditEventStore } from '../ports.js';
import { TimelineProjector } from '../projections/timeline.projector.js';

/**
 * Executed by the worker for every message delivered by RabbitMQ.
 * Delivery is at-least-once, so this handler must be safe to run more than once
 * for the same event.
 */
export class IngestAuditEventCommand extends Command<AppendResult> {
  constructor(readonly payload: unknown) {
    super();
  }
}

@CommandHandler(IngestAuditEventCommand)
export class IngestAuditEventHandler implements ICommandHandler<IngestAuditEventCommand> {
  constructor(
    @Inject(AUDIT_EVENT_STORE) private readonly store: AuditEventStore,
    @Inject(TimelineProjector) private readonly projector: TimelineProjector,
  ) {}

  async execute({ payload }: IngestAuditEventCommand): Promise<AppendResult> {
    const event = AuditEvent.parse(payload);
    const result = await this.store.append(event);

    // Project even when the event is a duplicate: if a previous attempt crashed
    // after the append but before the projection, the redelivery repairs the read model.
    // The projection is an idempotent upsert, so running it twice is harmless.
    await this.projector.project(event);

    return result;
  }
}
