import type { AuditEvent, AuditEventProps } from '../domain/audit-event.js';

/**
 * Ports (hexagonal architecture). The application layer depends only on these
 * interfaces; MongoDB and RabbitMQ adapters live in the infrastructure layer.
 */

export const AUDIT_EVENT_STORE = Symbol('AUDIT_EVENT_STORE');
export const TIMELINE_READ_MODEL = Symbol('TIMELINE_READ_MODEL');
export const OUTBOX = Symbol('OUTBOX');
export const EVENT_PUBLISHER = Symbol('EVENT_PUBLISHER');
export const CLOCK = Symbol('CLOCK');

export type AppendResult = 'inserted' | 'duplicate';

/** Append-only write model. Must be idempotent on eventId. */
export interface AuditEventStore {
  append(event: AuditEvent): Promise<AppendResult>;
}

export interface TimelineEntry {
  eventId: string;
  tenantId: string;
  entityType: string;
  entityId: string;
  occurredAt: Date;
  action: string;
  actor: { type: string; id: string };
  changedFields: string[];
}

export interface TimelinePageRequest {
  tenantId: string;
  entityType: string;
  entityId: string;
  limit: number;
  /** Exclusive position to continue from (newest first). */
  after?: { occurredAt: Date; eventId: string };
}

export interface TimelinePage {
  items: TimelineEntry[];
  hasMore: boolean;
}

/** Query-side projection, denormalized for the timeline screen. */
export interface TimelineReadModel {
  /** Idempotent: projecting the same event twice leaves one entry. */
  upsert(entry: TimelineEntry): Promise<void>;
  findPage(request: TimelinePageRequest): Promise<TimelinePage>;
}

export interface OutboxMessage {
  id: string;
  payload: AuditEventProps;
  attempts: number;
}

/** Durable buffer between "accepted by the API" and "published to the broker". */
export interface Outbox {
  /** Returns false when a message with the same id already exists (idempotent accept). */
  add(message: { id: string; payload: AuditEventProps }, now: Date): Promise<boolean>;
  /**
   * Leases up to `limit` pending messages so that several relay instances can run
   * in parallel without publishing the same message at the same time.
   */
  claim(limit: number, leaseMs: number, now: Date): Promise<OutboxMessage[]>;
  markPublished(id: string, now: Date): Promise<void>;
  /** Releases the lease and schedules the next attempt. */
  reschedule(id: string, nextAttemptAt: Date, lastError: string): Promise<void>;
}

/** Resolves only after the broker has confirmed the message (publisher confirms). */
export interface EventPublisher {
  publish(event: AuditEventProps): Promise<void>;
}

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };
