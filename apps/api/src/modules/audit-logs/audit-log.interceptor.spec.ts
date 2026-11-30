import { type CallHandler, type ExecutionContext, NotFoundException } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { AuditLogInterceptor } from './audit-log.interceptor';
import type { AuditLogsService } from './audit-logs.service';

function httpContext(request: object, statusCode = 200): ExecutionContext {
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ statusCode }) }),
  } as unknown as ExecutionContext;
}

const handler = (value: unknown): CallHandler => ({ handle: () => of(value) });

describe('AuditLogInterceptor', () => {
  const auditLogs = { record: jest.fn() };
  const interceptor = new AuditLogInterceptor(auditLogs as unknown as AuditLogsService);
  const staffRequest = {
    method: 'PATCH',
    route: { path: '/api/v1/courses/:id' },
    path: '/api/v1/courses/c1',
    params: { id: 'c1' },
    body: { title: 'New', password: 'secret' },
    ip: '127.0.0.1',
    headers: { 'user-agent': 'jest' },
    user: { id: 'a1', role: 'ADMIN' },
  };

  beforeEach(() => jest.resetAllMocks());

  it('records a staff change with secrets removed', async () => {
    await lastValueFrom(interceptor.intercept(httpContext(staffRequest), handler({ id: 'c1' })));
    expect(auditLogs.record).toHaveBeenCalledWith({
      actor_id: 'a1',
      actor_role: 'ADMIN',
      action: 'PATCH /api/v1/courses/:id',
      entity: 'courses',
      entity_id: 'c1',
      changes: { title: 'New', password: '[redacted]' },
      status_code: 200,
      ip: '127.0.0.1',
      user_agent: 'jest',
    });
  });

  it('records failed changes with their status', async () => {
    const failing: CallHandler = { handle: () => throwError(() => new NotFoundException()) };
    await expect(lastValueFrom(interceptor.intercept(httpContext(staffRequest), failing))).rejects.toThrow();
    expect(auditLogs.record).toHaveBeenCalledWith(expect.objectContaining({ status_code: 404 }));
  });

  it('ignores students and reads', async () => {
    await lastValueFrom(interceptor.intercept(httpContext({ ...staffRequest, user: { id: 'u1', role: 'USER' } }), handler(1)));
    await lastValueFrom(interceptor.intercept(httpContext({ ...staffRequest, method: 'GET' }), handler(1)));
    expect(auditLogs.record).not.toHaveBeenCalled();
  });
});
