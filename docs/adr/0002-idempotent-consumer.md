# ADR 0002: Idempotent consumer keyed by eventId

- Status: accepted
- Date: 2026-12

## Context

With at-least-once delivery (outbox relay, consumer redeliveries after a crash, retries),
the worker will see some events more than once. Exactly-once delivery is not available
end to end, so duplicates must be made harmless where they are processed.

## Decision

- The event store uses `_id = eventId`. A duplicate insert fails with `E11000` and the
  adapter returns `duplicate` instead of throwing.
- The timeline projection is an upsert by `eventId`.
- The handler **always** runs the projection, even for duplicates.

## Consequences

- A redelivery after a crash between "append" and "project" repairs the read model
  instead of leaving a permanent gap (covered by a unit test).
- The producer owns the `eventId`. Retrying a request with the same id is safe;
  generating a new id per retry would create duplicates, so the SDK contract says so.
- Ordering is not guaranteed by the broker under retries; the timeline sorts by
  `occurredAt` and `eventId`, so the final view does not depend on arrival order.
