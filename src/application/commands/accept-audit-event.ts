import { Inject } from '@nestjs/common';
import { CommandHandler, Command, type ICommandHandler } from '@nestjs/cqrs';
import { AuditEvent } from '../../domain/audit-event.js';
import { CLOCK, OUTBOX, type Clock, type Outbox } from '../ports.js';

export interface AcceptResult {
  eventId: string;
  duplicate: boolean;
}

/**
 * Entry point for producers that talk HTTP instead of AMQP.
 * The event is validated and written to the outbox in a single document write,
 * so a 202 response means "durably accepted" even if RabbitMQ is down.
 */
export class AcceptAuditEventCommand extends Command<AcceptResult> {
  constructor(readonly payload: unknown) {
    super();
  }
}

@CommandHandler(AcceptAuditEventCommand)
export class AcceptAuditEventHandler implements ICommandHandler<AcceptAuditEventCommand> {
  constructor(
    @Inject(OUTBOX) private readonly outbox: Outbox,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute({ payload }: AcceptAuditEventCommand): Promise<AcceptResult> {
    const event = AuditEvent.parse(payload);
    const added = await this.outbox.add(
      { id: event.eventId, payload: event.toJSON() },
      this.clock.now(),
    );
    return { eventId: event.eventId, duplicate: !added };
  }
}
