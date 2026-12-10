import { Inject, Injectable } from '@nestjs/common';
import type { Db, Filter } from 'mongodb';
import type {
  TimelineEntry,
  TimelinePage,
  TimelinePageRequest,
  TimelineReadModel,
} from '../../application/ports.js';
import { COLLECTIONS, MONGO_DB } from './mongo.js';

type TimelineDocument = Omit<TimelineEntry, 'eventId'> & { _id: string };

@Injectable()
export class MongoTimelineReadModel implements TimelineReadModel {
  constructor(@Inject(MONGO_DB) private readonly db: Db) {}

  private get collection() {
    return this.db.collection<TimelineDocument>(COLLECTIONS.timeline);
  }

  async upsert(entry: TimelineEntry): Promise<void> {
    const { eventId, ...fields } = entry;
    await this.collection.replaceOne({ _id: eventId }, fields, { upsert: true });
  }

  async findPage(request: TimelinePageRequest): Promise<TimelinePage> {
    const filter: Filter<TimelineDocument> = {
      tenantId: request.tenantId,
      entityType: request.entityType,
      entityId: request.entityId,
    };
    if (request.after) {
      filter.$or = [
        { occurredAt: { $lt: request.after.occurredAt } },
        { occurredAt: request.after.occurredAt, _id: { $lt: request.after.eventId } },
      ];
    }

    const docs = await this.collection
      .find(filter)
      .sort({ occurredAt: -1, _id: -1 })
      .limit(request.limit + 1)
      .toArray();

    const hasMore = docs.length > request.limit;
    const items = docs
      .slice(0, request.limit)
      .map(({ _id, ...rest }) => ({ eventId: _id, ...rest }));
    return { items, hasMore };
  }
}
