# ADR 0001: Accept events through a transactional outbox

- Status: accepted
- Date: 2026-12

## Context

Some producers cannot speak AMQP and send audit events over HTTP. If the API published
straight to RabbitMQ, a broker outage would force us to either reject events (producers
must retry, some will not) or accept them in memory (lost on a crash). Audit data must
not be lost once we said "accepted".

## Decision

The API validates the event and writes it to an `outbox` collection with a single
document insert (`_id = eventId`), then answers `202 Accepted`. A relay in the worker
leases pending messages, publishes them with publisher confirms and marks them as
published only after the broker confirms.

## Consequences

- The API has no runtime dependency on RabbitMQ and keeps accepting events during an outage.
- A crash between "confirmed" and "marked as published" causes a second publish.
  Delivery is therefore **at-least-once**, and consumers must be idempotent (ADR 0002).
- Leases (`leaseUntil`) let several worker instances run the relay safely; an expired
  lease means the holder is presumed dead and the message is picked up again.
- Published messages expire from the outbox after 7 days (TTL index).
- Because the write is a single document, no MongoDB multi-document transaction (and no
  replica set) is required. A service that changes business data _and_ emits an event
  would write both in one transaction instead.
