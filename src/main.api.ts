import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ApiModule } from './app/api.module.js';
import { loadEnv } from './config/env.js';
import { DomainExceptionFilter } from './infrastructure/http/domain-exception.filter.js';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.create(ApiModule.forRoot(env));
  app.useGlobalFilters(new DomainExceptionFilter());
  app.enableShutdownHooks();
  await app.listen(env.PORT);
}

void bootstrap();
