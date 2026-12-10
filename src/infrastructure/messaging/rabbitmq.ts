import { Logger } from '@nestjs/common';
import { connect, type ChannelModel } from 'amqplib';

/**
 * Fail-fast connection policy: if the broker connection drops, the process exits
 * and the orchestrator (ECS, Kubernetes) starts a fresh instance. Unacked messages
 * return to the queue, so nothing is lost. See docs/adr/0004.
 */
export async function connectRabbitMq(url: string): Promise<ChannelModel> {
  const logger = new Logger('RabbitMQ');
  const connection = await connect(url, {
    clientProperties: { connection_name: 'audit-pipeline' },
  });
  connection.on('error', (error) => logger.error(`connection error: ${error.message}`));
  connection.on('close', (error?: Error) => {
    if (error) {
      logger.error(`connection closed unexpectedly: ${error.message}; exiting`);
      process.exit(1);
    }
  });
  return connection;
}
