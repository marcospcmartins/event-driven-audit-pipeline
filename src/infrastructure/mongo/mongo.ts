import { MongoClient, type Db } from 'mongodb';

export const MONGO_DB = Symbol('MONGO_DB');

export const COLLECTIONS = {
  events: 'audit_events',
  outbox: 'outbox',
  timeline: 'timeline_entries',
} as const;

export async function connectMongo(
  url: string,
  dbName: string,
): Promise<{ client: MongoClient; db: Db }> {
  const client = await MongoClient.connect(url, { appName: 'event-driven-audit-pipeline' });
  const db = client.db(dbName);
  await ensureIndexes(db);
  return { client, db };
}

/** Indexes are part of the design: they enforce idempotency and serve the queries. */
export async function ensureIndexes(db: Db): Promise<void> {
  // _id = eventId on all three collections gives uniqueness (idempotency) for free.
  await db
    .collection(COLLECTIONS.outbox)
    .createIndex({ status: 1, nextAttemptAt: 1 }, { name: 'pending_by_next_attempt' });
  await db
    .collection(COLLECTIONS.outbox)
    .createIndex({ publishedAt: 1 }, { name: 'published_ttl', expireAfterSeconds: 7 * 24 * 3600 });
  await db
    .collection(COLLECTIONS.events)
    .createIndex(
      { tenantId: 1, 'entity.type': 1, 'entity.id': 1, occurredAt: -1 },
      { name: 'by_entity' },
    );
  await db
    .collection(COLLECTIONS.timeline)
    .createIndex(
      { tenantId: 1, entityType: 1, entityId: 1, occurredAt: -1, _id: -1 },
      { name: 'timeline_keyset' },
    );
}

export function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000
  );
}
