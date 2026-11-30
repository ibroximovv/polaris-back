import { entityFromRoute, entityIdFrom, redactSecrets, toAuditChanges } from './audit-log.utils';

describe('audit-log utils', () => {
  it('redacts secret keys at any depth', () => {
    expect(redactSecrets({ title: 'T', password: 'x', nested: [{ refresh_token: 'y', code: '1' }] })).toEqual({
      title: 'T',
      password: '[redacted]',
      nested: [{ refresh_token: '[redacted]', code: '[redacted]' }],
    });
  });

  it('keeps empty bodies as null and truncates huge ones', () => {
    expect(toAuditChanges(undefined)).toBeNull();
    expect(toAuditChanges({})).toBeNull();
    expect(toAuditChanges({ content: 'x'.repeat(20_000) })).toEqual({ truncated: true, length: expect.any(Number) });
  });

  it('takes the entity after the version segment', () => {
    expect(entityFromRoute('/api/v1/courses/:id')).toBe('courses');
    expect(entityFromRoute('/api/v1/lessons/materials/:materialId')).toBe('lessons');
    expect(entityFromRoute('/api/todos')).toBe('api');
  });

  it('finds the entity id in params or the created resource', () => {
    expect(entityIdFrom({ id: 'p1' }, null)).toBe('p1');
    expect(entityIdFrom({ questionId: 'q1' }, null)).toBe('q1');
    expect(entityIdFrom({}, { id: 'new' })).toBe('new');
    expect(entityIdFrom(undefined, 'text')).toBeNull();
  });
});
