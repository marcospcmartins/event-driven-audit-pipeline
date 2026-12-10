import { Inject, Injectable } from '@nestjs/common';
import type { Db } from 'mongodb';
import type { AuditEventProps } from '../../domain/audit-event.js';
import type { Outbox, OutboxMessage } from '../../application/ports.js';
import { COLLECTIONS, MONGO_DB, isDuplicateKeyError } from './mongo.js';

interface OutboxDocument {
  _id: string;
  payload: AuditEventProps;
  status: 'pending' | 'published';
  attempts: number;
  createdAt: Date;
  nextAttemptAt: Date;
  leaseUntil?: Date;
  publishedAt?: Date;
  lastError?: string;
}

@Injectable()
export class MongoOutbox implements Outbox {
  constructor(@Inject(MONGO_DB) private readonly db: Db) {}

  private get collection() {
    return this.db.collection<OutboxDocument>(COLLECTIONS.outbox);
  }

  async add(message: { id: string; payload: AuditEventProps }, now: Date): Promise<boolean> {
    try {
      await this.collection.insertOne({
        _id: message.id,
        payload: message.payload,
        status: 'pending',
        attempts: 0,
        createdAt: now,
        nextAttemptAt: now,
      });
      return true;
    } catch (error) {
      if (isDuplicateKeyError(error)) return false;
      throw error;
    }
  }

  async claim(limit: number, leaseMs: number, now: Date): Promise<OutboxMessage[]> {
    const claimed: OutboxMessage[] = [];
    const leaseUntil = new Date(now.getTime() + leaseMs);

    // findOneAndUpdate is atomic per document: two relay instances can never
    // lease the same message at the same time.
    while (claimed.length < limit) {
      const doc = await this.collection.findOneAndUpdate(
        {
          status: 'pending',
          nextAttemptAt: { $lte: now },
          $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }],
        },
        { $set: { leaseUntil }, $inc: { attempts: 1 } },
        { sort: { nextAttemptAt: 1 }, returnDocument: 'after' },
      );
      if (!doc) break;
      claimed.push({ id: doc._id, payload: doc.payload, attempts: doc.attempts });
    }
    return claimed;
  }

  async markPublished(id: string, now: Date): Promise<void> {
    await this.collection.updateOne(
      { _id: id },
      { $set: { status: 'published', publishedAt: now }, $unset: { leaseUntil: '' } },
    );
  }

  async reschedule(id: string, nextAttemptAt: Date, lastError: string): Promise<void> {
    await this.collection.updateOne(
      { _id: id },
      { $set: { nextAttemptAt, lastError }, $unset: { leaseUntil: '' } },
    );
  }
}
