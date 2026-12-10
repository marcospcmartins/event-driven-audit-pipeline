import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { z } from 'zod';
import {
  GetEntityTimelineQuery,
  type TimelineResult,
} from '../../application/queries/get-entity-timeline.js';
import { ZodValidationPipe } from './zod-validation.pipe.js';

const paramsSchema = z.object({
  tenantId: z.string().min(1).max(128),
  entityType: z.string().min(1).max(128),
  entityId: z.string().min(1).max(128),
});

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(512).optional(),
});

@Controller('v1/tenants/:tenantId/entities/:entityType/:entityId/timeline')
export class TimelineController {
  constructor(@Inject(QueryBus) private readonly queryBus: QueryBus) {}

  @Get()
  get(
    @Param(new ZodValidationPipe(paramsSchema)) params: z.infer<typeof paramsSchema>,
    @Query(new ZodValidationPipe(querySchema)) query: z.infer<typeof querySchema>,
  ): Promise<TimelineResult> {
    return this.queryBus.execute(
      new GetEntityTimelineQuery(
        params.tenantId,
        params.entityType,
        params.entityId,
        query.limit,
        query.cursor,
      ),
    );
  }
}
