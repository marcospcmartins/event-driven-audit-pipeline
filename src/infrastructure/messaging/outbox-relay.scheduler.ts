import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { OutboxRelay } from '../../application/outbox-relay.js';

export const RELAY_INTERVAL_MS = Symbol('RELAY_INTERVAL_MS');

/** Polls the outbox. Drains quickly while there is backlog, sleeps when idle. */
@Injectable()
export class OutboxRelayScheduler implements OnApplicationShutdown {
  private readonly logger = new Logger(OutboxRelayScheduler.name);
  private running = false;
  private loop?: Promise<void>;

  constructor(
    @Inject(OutboxRelay) private readonly relay: OutboxRelay,
    @Inject(RELAY_INTERVAL_MS) private readonly intervalMs: number,
  ) {}

  start(): void {
    this.running = true;
    this.loop = this.run();
  }

  private async run(): Promise<void> {
    while (this.running) {
      let published = 0;
      try {
        ({ published } = await this.relay.runOnce());
      } catch (error) {
        this.logger.error('outbox relay iteration failed', error);
      }
      if (published === 0) await sleep(this.intervalMs);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    this.running = false;
    await this.loop;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
