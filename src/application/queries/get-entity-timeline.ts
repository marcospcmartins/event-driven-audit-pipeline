import { Inject } from '@nestjs/common';
import { QueryHandler, Query, type IQueryHandler } from '@nestjs/cqrs';
import { TIMELINE_READ_MODEL, type TimelineEntry, type TimelineReadModel } from '../ports.js';
import { decodeCursor, encodeCursor } from './cursor.js';

export interface TimelineResult {
  items: TimelineEntry[];
  nextCursor: string | null;
}

export class GetEntityTimelineQuery extends Query<TimelineResult> {
  constructor(
    readonly tenantId: string,
    readonly entityType: string,
    readonly entityId: string,
    readonly limit: number,
    readonly cursor?: string,
  ) {
    super();
  }
}

/** Newest-first timeline of one entity, with keyset (cursor) pagination. */
@QueryHandler(GetEntityTimelineQuery)
export class GetEntityTimelineHandler implements IQueryHandler<GetEntityTimelineQuery> {
  constructor(@Inject(TIMELINE_READ_MODEL) private readonly readModel: TimelineReadModel) {}

  async execute(query: GetEntityTimelineQuery): Promise<TimelineResult> {
    const page = await this.readModel.findPage({
      tenantId: query.tenantId,
      entityType: query.entityType,
      entityId: query.entityId,
      limit: query.limit,
      after: query.cursor ? decodeCursor(query.cursor) : undefined,
    });

    const last = page.items.at(-1);
    return {
      items: page.items,
      nextCursor: page.hasMore && last ? encodeCursor(last) : null,
    };
  }
}
