import type { JobsOptions, Queue } from 'bullmq';

/** How long to wait for Redis when adding a job. */
export const ENQUEUE_TIMEOUT_MS = 5000;

/**
 * `queue.add` that fails fast: with Redis down, ioredis keeps the command waiting forever
 * (maxRetriesPerRequest: null), which would hang the HTTP request. Rejects after `timeoutMs`.
 */
export async function addJob<T>(
  queue: Queue<T>,
  name: string,
  data: T,
  options?: JobsOptions,
  timeoutMs = ENQUEUE_TIMEOUT_MS,
): Promise<{ id: string | null }> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Redis did not answer within ${timeoutMs} ms`)), timeoutMs);
  });
  try {
    // BullMQ's generic name types are stricter than needed here.
    const add = queue.add.bind(queue) as (name: string, data: T, options?: JobsOptions) => Promise<{ id?: string }>;
    const job = await Promise.race([add(name, data, options), timeout]);
    return { id: job.id ?? null };
  } finally {
    clearTimeout(timer);
  }
}
