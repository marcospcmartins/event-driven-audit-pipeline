# Event-driven audit pipeline

[![CI](https://github.com/marcospcmartins/event-driven-audit-pipeline/actions/workflows/ci.yml/badge.svg)](https://github.com/marcospcmartins/event-driven-audit-pipeline/actions/workflows/ci.yml)

A reference implementation of an **audit trail service** for a multi-tenant SaaS:
producers report "who did what to which entity", and the service stores those facts
reliably and serves a per-entity timeline.

It is built around the problems that show up in production, not in tutorials:

| Problem                                  | How it is handled                                                                                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Broker down while producers keep sending | **Transactional outbox**: the API answers `202` only after a durable write, a relay publishes later ([ADR 0001](docs/adr/0001-transactional-outbox.md)) |
| The same event delivered twice           | **Idempotent consumer** keyed by `eventId`, idempotent projection ([ADR 0002](docs/adr/0002-idempotent-consumer.md))                                    |
| Database timeout during processing       | **Retry with exponential backoff** through per-delay TTL queues ([ADR 0003](docs/adr/0003-retry-and-dead-letter.md))                                    |
| Poison message (invalid payload)         | Straight to the **dead-letter queue** with the failure reason, no hot loop                                                                              |
| Fast reads on large histories            | **CQRS** read model + **keyset pagination** ([ADR 0004](docs/adr/0004-cqrs-read-model.md))                                                              |
| Broker connection lost                   | **Fail fast** and let the orchestrator restart; unacked messages return to the queue ([ADR 0005](docs/adr/0005-fail-fast-broker-connection.md))         |

## Architecture

```mermaid
flowchart LR
    P[Producer services] -- POST /v1/audit-events --> API
    subgraph API [API process]
        C1[AcceptAuditEvent<br/>command] --> OB[(outbox)]
        Q1[GetEntityTimeline<br/>query] --> TL[(timeline_entries)]
    end
    subgraph Worker [Worker process]
        R[Outbox relay<br/>leases + confirms]
        K[Consumer<br/>manual ack]
        H[IngestAuditEvent<br/>command]
    end
    OB --> R -- publish --> EX{{audit.events<br/>topic}}
    EX --> IQ[[audit.ingestion<br/>quorum queue]] --> K --> H
    H --> ES[(audit_events<br/>append-only)]
    H --> TL
    K -- transient error --> RX{{audit.retry}} --> RQ[[retry.{delay}ms<br/>TTL queues]] -- TTL expired --> IQ
    K -- permanent / exhausted --> DLX{{audit.dlx}} --> DLQ[[audit.ingestion.dlq]]
    U[Timeline UI] -- GET timeline --> Q1
```

The code follows a **hexagonal** layout. The domain and application layers know nothing
about MongoDB or RabbitMQ; they depend on ports, and adapters live in `infrastructure`.

```
src/
├── domain/            AuditEvent (validated, immutable), domain errors
├── application/       commands, queries, projection, outbox relay, retry policy, ports
├── infrastructure/
│   ├── http/          controllers, validation pipe, error mapping
│   ├── mongo/         event store, outbox, timeline read model, indexes
│   └── messaging/     topology, confirmed publisher, consumer, relay scheduler
├── app/               Nest modules wiring adapters to ports (API and worker)
├── main.api.ts        HTTP process (no broker dependency)
└── main.worker.ts     relay + consumer process
```

## Event contract

```json
{
  "eventId": "8f0f6a2e-6a7b-4f63-9b5b-2c1f0f1e7a10",
  "schemaVersion": 1,
  "tenantId": "acme",
  "occurredAt": "2026-11-20T14:00:00.000Z",
  "actor": { "type": "user", "id": "agent-42" },
  "action": "contact.updated",
  "entity": { "type": "contact", "id": "c-1001" },
  "changes": [{ "field": "email", "from": "old@acme.io", "to": "new@acme.io" }],
  "metadata": { "source": "crm-ui" }
}
```

The producer generates `eventId` once and reuses it on every retry. That is what makes the
whole chain idempotent.

## API

| Method | Path                                                                              | Description                                                                         |
| ------ | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `POST` | `/v1/audit-events`                                                                | Accept an event. `202` with `{ eventId, duplicate }`, `400` with the list of issues |
| `GET`  | `/v1/tenants/:tenantId/entities/:entityType/:entityId/timeline?limit=20&cursor=…` | Newest-first timeline with `nextCursor`                                             |
| `GET`  | `/health`                                                                         | Liveness                                                                            |

Authentication is intentionally out of scope here; see
[secure-healthcare-api](https://github.com/marcospcmartins/secure-healthcare-api) for JWT
scopes, HMAC request signing and rate limiting.

## Running locally

Requirements: Node.js 22, pnpm, Docker.

```bash
pnpm install
docker compose up -d mongo rabbitmq   # or `docker compose up --build` to run everything
cp .env.example .env
pnpm dev:api        # terminal 1
pnpm dev:worker     # terminal 2
pnpm example:produce
```

RabbitMQ management UI: http://localhost:15672 (guest/guest). Stop the worker, send
events and watch them wait in the outbox; start it again and watch them flow.

## Tests

```bash
pnpm test                                   # unit + e2e with in-memory adapters
MONGO_URL=mongodb://localhost:27017 \
AMQP_URL=amqp://guest:guest@localhost:5672 \
pnpm vitest run test/integration            # real MongoDB and RabbitMQ
```

- **Unit**: domain validation, retry policy, cursor, idempotency (including crash
  recovery between append and projection), outbox leasing and backoff, consumer
  ack/retry/dead-letter decisions.
- **E2E**: HTTP → outbox → relay → ingest → paginated timeline, with in-memory adapters.
- **Integration** (runs in CI against service containers): MongoDB adapters and the full
  RabbitMQ retry → TTL → dead-letter cycle.

## Trade-offs and next steps

- At-least-once is a deliberate choice: duplicates are cheap to absorb, lost audit events are not.
- The read model is eventually consistent; a client that needs read-your-writes can poll by `eventId`.
- Next: OpenTelemetry trace propagation through message headers, a DLQ replay command,
  per-tenant retention policies and an AMQP client SDK for producers.

## License

MIT
