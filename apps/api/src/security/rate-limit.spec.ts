import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { AppThrottlerGuard, throttlerOptions } from './rate-limit';

describe('rate limit', () => {
  const guard = new AppThrottlerGuard(throttlerOptions(), {} as ThrottlerStorage, new Reflector());
  const skip = (type: string): Promise<boolean> =>
    (guard as unknown as { shouldSkip(c: ExecutionContext): Promise<boolean> }).shouldSkip({
      getType: () => type,
    } as ExecutionContext);

  it('counts HTTP requests only', async () => {
    await expect(skip('http')).resolves.toBe(false);
    await expect(skip('ws')).resolves.toBe(true);
  });

  it('uses the configured window', () => {
    expect((throttlerOptions() as { throttlers: unknown }).throttlers).toEqual([{ name: 'default', ttl: 60_000, limit: 120 }]);
  });
});
