const SECRET_KEY = /password|token|secret|^code$|authorization/i;
const MAX_CHANGES_LENGTH = 10_000;

/** Deep copy with secret-looking keys replaced, so a body can be stored safely. */
export function redactSecrets(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[depth limit]';
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item, depth + 1));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        SECRET_KEY.test(key) ? '[redacted]' : redactSecrets(item, depth + 1),
      ]),
    );
  }
  return value;
}

/** Redacted body, or a marker when it is empty or too large to keep. */
export function toAuditChanges(body: unknown): unknown {
  if (body === undefined || body === null) return null;
  if (typeof body === 'object' && Object.keys(body as object).length === 0) return null;
  const redacted = redactSecrets(body);
  const length = JSON.stringify(redacted)?.length ?? 0;
  return length > MAX_CHANGES_LENGTH ? { truncated: true, length } : redacted;
}

/** "/api/v1/courses/:id" -> "courses"; the first segment after the version (or the last static one). */
export function entityFromRoute(routePath: string): string {
  const segments = routePath.split('/').filter((segment) => segment !== '');
  const version = segments.findIndex((segment) => /^v\d+$/.test(segment));
  const candidate = version >= 0 ? segments[version + 1] : segments.find((segment) => !segment.startsWith(':'));
  return candidate ?? 'unknown';
}

/** `:id` param, else the first uuid-like param, else the id of a created resource. */
export function entityIdFrom(params: Record<string, string> | undefined, responseBody: unknown): string | null {
  if (params?.id) return params.id;
  const firstParam = params ? Object.values(params).find((value) => typeof value === 'string' && value !== '') : undefined;
  if (firstParam) return firstParam;
  if (responseBody !== null && typeof responseBody === 'object' && 'id' in responseBody) {
    const id = (responseBody as { id: unknown }).id;
    if (typeof id === 'string') return id;
  }
  return null;
}
