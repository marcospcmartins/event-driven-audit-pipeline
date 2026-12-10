# ADR 0005: Fail fast when the broker connection drops

- Status: accepted
- Date: 2026-12

## Context

Reconnecting an AMQP client in-process means re-creating channels, re-asserting the
topology and re-registering consumers while in-flight handlers may still try to ack on a
dead channel. It is easy to get subtly wrong.

## Decision

The worker exits with a non-zero code when the connection closes unexpectedly and relies
on the orchestrator (ECS, Kubernetes, `restart: unless-stopped` in compose) to start a
clean instance. Startup asserts the topology idempotently.

## Consequences

- Unacked messages return to the queue automatically, so no data is lost.
- A broker restart causes a short processing pause, which is acceptable for audit data
  (the API keeps accepting events thanks to the outbox).
- The API process never connects to RabbitMQ and is unaffected.
