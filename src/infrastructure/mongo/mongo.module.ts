import {
  Global,
  Inject,
  Module,
  type DynamicModule,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { MongoClient } from 'mongodb';
import { MONGO_DB, connectMongo } from './mongo.js';

const MONGO_CLIENT = Symbol('MONGO_CLIENT');

@Global()
@Module({})
export class MongoModule implements OnApplicationShutdown {
  constructor(@Inject(MONGO_CLIENT) private readonly client: MongoClient) {}

  static forRoot(url: string, dbName: string): DynamicModule {
    const connection = { promise: undefined as ReturnType<typeof connectMongo> | undefined };
    const connected = () => (connection.promise ??= connectMongo(url, dbName));
    return {
      module: MongoModule,
      providers: [
        { provide: MONGO_CLIENT, useFactory: async () => (await connected()).client },
        { provide: MONGO_DB, useFactory: async () => (await connected()).db },
      ],
      exports: [MONGO_DB],
    };
  }

  async onApplicationShutdown(): Promise<void> {
    await this.client.close();
  }
}
