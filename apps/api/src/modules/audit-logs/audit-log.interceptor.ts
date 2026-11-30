import { type CallHandler, type ExecutionContext, HttpException, Injectable, type NestInterceptor } from '@nestjs/common';
import { type Observable, tap } from 'rxjs';
import type { AuthenticatedRequest } from '../auth/decorators/current-user.decorator';
import { isStaff } from '../auth/roles';
import { AuditLogsService } from './audit-logs.service';
import { entityFromRoute, entityIdFrom, toAuditChanges } from './audit-log.utils';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Registered globally: every successful or failed change (POST/PUT/PATCH/DELETE) made by staff
 * is written to the audit log. Student actions are not logged here.
 */
@Injectable()
export class AuditLogInterceptor implements NestInterceptor {
  constructor(private readonly auditLogs: AuditLogsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user || !isStaff(user.role) || !MUTATING.has(request.method)) return next.handle();

    const record = (statusCode: number, responseBody: unknown): void => {
      const routePath = (request.route as { path?: string } | undefined)?.path ?? request.path;
      this.auditLogs.record({
        actor_id: user.id,
        actor_role: user.role,
        action: `${request.method} ${routePath}`,
        entity: entityFromRoute(routePath),
        entity_id: entityIdFrom(request.params as Record<string, string>, responseBody),
        changes: toAuditChanges(request.body),
        status_code: statusCode,
        ip: request.ip ?? null,
        user_agent: request.headers['user-agent']?.slice(0, 500) ?? null,
      });
    };

    return next.handle().pipe(
      tap({
        next: (body) => record(context.switchToHttp().getResponse<{ statusCode: number }>().statusCode, body),
        error: (error: unknown) => record(error instanceof HttpException ? error.getStatus() : 500, null),
      }),
    );
  }
}
