import { z } from 'zod';
import { InvalidAuditEventError } from './errors.js';

/**
 * An audit event is an immutable fact: "actor X did action Y on entity Z at time T".
 * Events are append-only. They are never updated or deleted by the pipeline.
 */
const identifier = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/, 'only letters, digits and . _ : - are allowed');

export const auditEventSchema = z.object({
  eventId: z.uuid(),
  schemaVersion: z.literal(1),
  tenantId: identifier,
  occurredAt: z.iso.datetime({ offset: true }),
  actor: z.object({
    type: z.enum(['user', 'service', 'system']),
    id: identifier,
  }),
  action: z
    .string()
    .regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/, 'use dotted lowercase, e.g. "contact.updated"'),
  entity: z.object({
    type: identifier,
    id: identifier,
  }),
  changes: z
    .array(
      z.object({
        field: z.string().min(1).max(256),
        from: z.unknown().optional(),
        to: z.unknown().optional(),
      }),
    )
    .max(200)
    .default([]),
  metadata: z.record(z.string(), z.string().max(1024)).default({}),
});

export type AuditEventProps = z.infer<typeof auditEventSchema>;

export class AuditEvent {
  private constructor(private readonly props: Readonly<AuditEventProps>) {}

  /** Parses untrusted input (HTTP body or message payload). Throws InvalidAuditEventError. */
  static parse(input: unknown): AuditEvent {
    const result = auditEventSchema.safeParse(input);
    if (!result.success) {
      throw new InvalidAuditEventError(
        result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
      );
    }
    return new AuditEvent(Object.freeze(result.data));
  }

  get eventId(): string {
    return this.props.eventId;
  }

  get tenantId(): string {
    return this.props.tenantId;
  }

  get occurredAt(): Date {
    return new Date(this.props.occurredAt);
  }

  get action(): string {
    return this.props.action;
  }

  get actor(): AuditEventProps['actor'] {
    return this.props.actor;
  }

  get entity(): AuditEventProps['entity'] {
    return this.props.entity;
  }

  get changedFields(): string[] {
    return this.props.changes.map((change) => change.field);
  }

  toJSON(): AuditEventProps {
    return { ...this.props };
  }
}
