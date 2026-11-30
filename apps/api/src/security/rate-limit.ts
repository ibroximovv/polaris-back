import { type ExecutionContext, Injectable } from '@nestjs/common';
import { Throttle, ThrottlerGuard, type ThrottlerModuleOptions } from '@nestjs/throttler';
import { envs } from '../config/envs';

export function throttlerOptions(): ThrottlerModuleOptions {
  return {
    throttlers: [{ name: 'default', ttl: envs.RATE_LIMIT_TTL * 1000, limit: envs.RATE_LIMIT_MAX }],
    errorMessage: 'Too many requests, please slow down',
  };
}

/**
 * Global rate limit per client IP. Only HTTP: socket.io events are not counted here.
 * Counters live in memory, so with several instances each one counts on its own.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override async shouldSkip(context: ExecutionContext): Promise<boolean> {
    return !envs.RATE_LIMIT_ENABLED || context.getType() !== 'http';
  }
}

/** Stricter limit for sign-in, registration and SMS code routes (brute force, SMS spend). */
export const AuthThrottle = (): MethodDecorator & ClassDecorator =>
  Throttle({ default: { limit: envs.RATE_LIMIT_AUTH_MAX, ttl: envs.RATE_LIMIT_TTL * 1000 } });
