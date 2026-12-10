# ADR 0003: Retry with per-delay TTL queues, then dead-letter

- Status: accepted
- Date: 2026-12

## Context

Failures fall into two groups. Transient ones (database timeout, failover) usually succeed
later. Permanent ones (invalid payload) never will. Requeueing every failure immediately
creates hot loops; dropping them loses audit data.

## Decision

- `decideOnFailure` (pure function, unit tested) classifies the error:
  permanent → dead-letter now; transient → retry with exponential backoff up to
  `MAX_DELIVERY_ATTEMPTS`, then dead-letter.
- Retries are published to `audit.retry` with the delay as routing key. Each delay has its
  own queue with `x-message-ttl`; on expiry RabbitMQ dead-letters the message back to
  `audit.ingestion` through the default exchange.
- The attempt number travels in the `x-attempt` header. Broker `x-death` headers are
  stripped on republish so they do not grow forever.
- The original message is acked only after the republish is confirmed. If the republish
  fails, the original is nacked with requeue, so nothing is lost.
- Dead-lettered messages carry `x-failure-reason` and stay in `audit.ingestion.dlq` (quorum
  queue) for inspection and replay.

## Alternatives considered

- **Single delay queue with per-message TTL**: RabbitMQ only expires messages at the head
  of a queue, so a long delay blocks shorter ones (head-of-line blocking).
- **Delayed message exchange plugin**: simpler topology but an extra plugin to operate,
  and messages wait in Mnesia rather than in a replicated queue.
