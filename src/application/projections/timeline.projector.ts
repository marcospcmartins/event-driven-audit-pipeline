import { Inject, Injectable } from '@nestjs/common';
import type { AuditEvent } from '../../domain/audit-event.js';
import { TIMELINE_READ_MODEL, type TimelineReadModel } from '../ports.js';

/** Builds the denormalized timeline read model from audit events. */
@Injectable()
export class TimelineProjector {
  constructor(@Inject(TIMELINE_READ_MODEL) private readonly readModel: TimelineReadModel) {}

  async project(event: AuditEvent): Promise<void> {
    await this.readModel.upsert({
      eventId: event.eventId,
      tenantId: event.tenantId,
      entityType: event.entity.type,
      entityId: event.entity.id,
      occurredAt: event.occurredAt,
      action: event.action,
      actor: { type: event.actor.type, id: event.actor.id },
      changedFields: event.changedFields,
    });
  }
}
