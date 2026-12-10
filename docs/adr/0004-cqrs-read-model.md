# ADR 0004: CQRS with a denormalized timeline read model

- Status: accepted
- Date: 2026-12

## Context

The main read use case is "show me what happened to this entity, newest first", with
pagination, at a much higher rate than writes are inspected in raw form. The raw events
contain change payloads that the timeline screen does not need.

## Decision

- Write side: append-only `audit_events` (source of truth, never updated).
- Read side: `timeline_entries`, one small document per event, shaped for the screen and
  covered by a compound index `(tenantId, entityType, entityId, occurredAt desc, _id desc)`.
- Queries use **keyset pagination** with an opaque cursor `(occurredAt, eventId)`, which
  stays fast on deep pages, unlike `skip`.
- Commands and queries go through `@nestjs/cqrs` buses; handlers depend only on ports.

## Consequences

- The read model is eventually consistent (milliseconds to seconds behind the API's 202).
- Because the projection is rebuilt from the event store, it can be dropped and replayed
  when the screen needs a new shape.
