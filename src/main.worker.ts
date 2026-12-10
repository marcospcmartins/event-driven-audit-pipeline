import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './app/worker.module.js';
import { loadEnv } from './config/env.js';
import { AuditEventConsumer } from './infrastructure/messaging/audit-event.consumer.js';
import { OutboxRelayScheduler } from './infrastructure/messaging/outbox-relay.scheduler.js';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.createApplicationContext(WorkerModule.forRoot(env));
  app.enableShutdownHooks();
  app.get(OutboxRelayScheduler).start();
  await app.get(AuditEventConsumer).start();
}

void bootstrap();
