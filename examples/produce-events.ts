/**
 * Sends a burst of sample events to the HTTP API, including one duplicate,
 * so you can watch the outbox, the queues and the timeline in action.
 *
 *   pnpm example:produce            # API at http://localhost:3000
 */
import { randomUUID } from 'node:crypto';

const api = process.env.API_URL ?? 'http://localhost:3000';
const actions = ['contact.created', 'contact.updated', 'contact.tagged', 'contact.merged'];

async function send(body: unknown): Promise<void> {
  const response = await fetch(`${api}/v1/audit-events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  console.log(response.status, await response.text());
}

const events = actions.map((action, i) => ({
  eventId: randomUUID(),
  schemaVersion: 1,
  tenantId: 'acme',
  occurredAt: new Date(Date.now() + i * 1000).toISOString(),
  actor: { type: 'user', id: 'agent-42' },
  action,
  entity: { type: 'contact', id: 'c-1001' },
  changes:
    action === 'contact.updated' ? [{ field: 'email', from: 'a@acme.io', to: 'b@acme.io' }] : [],
}));

for (const event of events) await send(event);
await send(events[0]); // duplicate: accepted again, stored once

console.log(`\nTimeline: ${api}/v1/tenants/acme/entities/contact/c-1001/timeline`);
