import type { ConfirmChannel, Options } from 'amqplib';

/** Publishes and resolves only when the broker has confirmed (or rejects on nack). */
export function publishConfirmed(
  channel: ConfirmChannel,
  exchange: string,
  routingKey: string,
  content: Buffer,
  options: Options.Publish,
): Promise<void> {
  return new Promise((resolve, reject) => {
    channel.publish(exchange, routingKey, content, options, (error: unknown) => {
      if (error) {
        reject(error instanceof Error ? error : new Error('message nacked by broker'));
      } else {
        resolve();
      }
    });
  });
}
