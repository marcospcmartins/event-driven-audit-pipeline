import { Body, Controller, HttpCode, HttpStatus, Inject, Post } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import {
  AcceptAuditEventCommand,
  type AcceptResult,
} from '../../application/commands/accept-audit-event.js';

@Controller('v1/audit-events')
export class AuditEventsController {
  constructor(@Inject(CommandBus) private readonly commandBus: CommandBus) {}

  /**
   * 202 Accepted: the event is durable (outbox) and will be processed asynchronously.
   * Sending the same eventId again is safe and returns `duplicate: true`.
   */
  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  accept(@Body() body: unknown): Promise<AcceptResult> {
    return this.commandBus.execute(new AcceptAuditEventCommand(body));
  }
}
