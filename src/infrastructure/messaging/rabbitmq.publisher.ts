import { Inject, Injectable } from '@nestjs/common';
import type { ConfirmChannel } from 'amqplib';
import type { AuditEventProps } from '../../domain/audit-event.js';
import type { EventPublisher } from '../../application/ports.js';
import { publishConfirmed } from './confirm-publish.js';
import { TOPOLOGY } from './topology.js';

export const PUBLISH_CHANNEL = Symbol('PUBLISH_CHANNEL');

@Injectable()
export class RabbitMqEventPublisher implements EventPublisher {
  constructor(@Inject(PUBLISH_CHANNEL) private readonly channel: ConfirmChannel) {}

  publish(event: AuditEventProps): Promise<void> {
    return publishConfirmed(
      this.channel,
      TOPOLOGY.eventsExchange,
      event.action,
      Buffer.from(JSON.stringify(event)),
      {
        persistent: true,
        contentType: 'application/json',
        messageId: event.eventId,
        timestamp: Math.floor(Date.now() / 1000),
        headers: { 'x-tenant-id': event.tenantId, 'x-attempt': 1 },
      },
    );
  }
}
