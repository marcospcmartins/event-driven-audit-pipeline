import { Inject, Injectable } from '@nestjs/common';
import type { Db } from 'mongodb';
import type { AuditEvent } from '../../domain/audit-event.js';
import type { AppendResult, AuditEventStore } from '../../application/ports.js';
import { COLLECTIONS, MONGO_DB, isDuplicateKeyError } from './mongo.js';

interface AuditEventDocument {
  _id: string;
  tenantId: string;
  occurredAt: Date;
  receivedAt: Date;
  [key: string]: unknown;
}

@Injectable()
export class MongoAuditEventStore implements AuditEventStore {
  constructor(@Inject(MONGO_DB) private readonly db: Db) {}

  async append(event: AuditEvent): Promise<AppendResult> {
    const { eventId, occurredAt: _occurredAt, ...rest } = event.toJSON();
    try {
      await this.db.collection<AuditEventDocument>(COLLECTIONS.events).insertOne({
        ...rest,
        _id: eventId,
        occurredAt: event.occurredAt,
        receivedAt: new Date(),
      });
      return 'inserted';
    } catch (error) {
      if (isDuplicateKeyError(error)) return 'duplicate';
      throw error;
    }
  }
}
