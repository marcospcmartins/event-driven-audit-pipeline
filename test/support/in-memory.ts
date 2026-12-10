import type { AuditEvent, AuditEventProps } from '../../src/domain/audit-event.js';
import type {
  AppendResult,
  AuditEventStore,
  Clock,
  EventPublisher,
  Outbox,
  OutboxMessage,
  TimelineEntry,
  TimelinePage,
  TimelinePageRequest,
  TimelineReadModel,
} from '../../src/application/ports.js';

/** In-memory adapters: same contracts as the MongoDB/RabbitMQ ones, used by the tests. */

export class InMemoryAuditEventStore implements AuditEventStore {
  readonly events = new Map<string, AuditEventProps>();
  failNextAppends = 0;

  async append(event: AuditEvent): Promise<AppendResult> {
    if (this.failNextAppends > 0) {
      this.failNextAppends--;
      throw new Error('database unavailable');
    }
    if (this.events.has(event.eventId)) return 'duplicate';
    this.events.set(event.eventId, event.toJSON());
    return 'inserted';
  }
}

export class InMemoryTimelineReadModel implements TimelineReadModel {
  readonly entries = new Map<string, TimelineEntry>();

  async upsert(entry: TimelineEntry): Promise<void> {
    this.entries.set(entry.eventId, entry);
  }

  async findPage(request: TimelinePageRequest): Promise<TimelinePage> {
    const sorted = [...this.entries.values()]
      .filter(
        (e) =>
          e.tenantId === request.tenantId &&
          e.entityType === request.entityType &&
          e.entityId === request.entityId,
      )
      .sort((a, b) => compareDesc(a, b));
    const after = request.after;
    const remaining = after ? sorted.filter((e) => compareDesc(e, after) > 0) : sorted;
    return {
      items: remaining.slice(0, request.limit),
      hasMore: remaining.length > request.limit,
    };
  }
}

/** Newest first; ties broken by eventId descending (same order as the Mongo index). */
function compareDesc(
  a: { occurredAt: Date; eventId: string },
  b: { occurredAt: Date; eventId: string },
): number {
  const byTime = b.occurredAt.getTime() - a.occurredAt.getTime();
  if (byTime !== 0) return byTime;
  return a.eventId < b.eventId ? 1 : a.eventId > b.eventId ? -1 : 0;
}

interface StoredOutboxMessage extends OutboxMessage {
  status: 'pending' | 'published';
  nextAttemptAt: Date;
  leaseUntil?: Date;
  lastError?: string;
}

export class InMemoryOutbox implements Outbox {
  readonly messages = new Map<string, StoredOutboxMessage>();

  async add(message: { id: string; payload: AuditEventProps }, now: Date): Promise<boolean> {
    if (this.messages.has(message.id)) return false;
    this.messages.set(message.id, {
      ...message,
      attempts: 0,
      status: 'pending',
      nextAttemptAt: now,
    });
    return true;
  }

  async claim(limit: number, leaseMs: number, now: Date): Promise<OutboxMessage[]> {
    const claimable = [...this.messages.values()].filter(
      (m) =>
        m.status === 'pending' && m.nextAttemptAt <= now && (!m.leaseUntil || m.leaseUntil <= now),
    );
    return claimable.slice(0, limit).map((m) => {
      m.leaseUntil = new Date(now.getTime() + leaseMs);
      m.attempts++;
      return { id: m.id, payload: m.payload, attempts: m.attempts };
    });
  }

  async markPublished(id: string): Promise<void> {
    const m = this.messages.get(id);
    if (m) {
      m.status = 'published';
      m.leaseUntil = undefined;
    }
  }

  async reschedule(id: string, nextAttemptAt: Date, lastError: string): Promise<void> {
    const m = this.messages.get(id);
    if (m) {
      m.nextAttemptAt = nextAttemptAt;
      m.lastError = lastError;
      m.leaseUntil = undefined;
    }
  }
}

/** Collects published events; can simulate a broker outage. */
export class FakePublisher implements EventPublisher {
  readonly published: AuditEventProps[] = [];
  down = false;

  async publish(event: AuditEventProps): Promise<void> {
    if (this.down) throw new Error('broker unavailable');
    this.published.push(event);
  }
}

export class FixedClock implements Clock {
  constructor(private current: Date) {}

  now(): Date {
    return new Date(this.current);
  }

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}
