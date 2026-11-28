import { Queue } from 'bullmq';
import { connectRedis, queueName, queueUrl } from './config.js';

export function createPublisher(log) {
  const connection = connectRedis(queueUrl);
  const queue = new Queue(queueName, {
    connection,
    defaultJobOptions: {
      attempts: 8, backoff: { type: 'exponential', delay: 500 },
      removeOnComplete: true, removeOnFail: { age: 7 * 86400, count: 10000 }
    }
  });
  queue.on('error', err => log.warn({ err }, 'Analytics queue unavailable'));
  const pending = new Set();
  return {
    track(event) {
      if (connection.status !== 'ready' || pending.size >= 2048) {
        log.warn({ eventId: event.id }, 'Analytics event dropped before enqueue');
        return;
      }
      const task = queue.add('click', event, { jobId: event.id })
        .catch(err => log.warn({ err, eventId: event.id }, 'Analytics enqueue failed'))
        .finally(() => pending.delete(task));
      pending.add(task);
    },
    async close() {
      await Promise.allSettled([...pending]);
      await queue.close();
      connection.disconnect();
    }
  };
}
