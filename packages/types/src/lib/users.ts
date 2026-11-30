// User shapes returned by the API. Never contains password or token hashes.

/** SUPER_ADMIN can do everything ADMIN can, plus manage admins and read the audit log. */
export type UserRole = 'USER' | 'ADMIN' | 'SUPER_ADMIN';

export const USER_ROLES: readonly UserRole[] = ['USER', 'ADMIN', 'SUPER_ADMIN'];

export interface User {
  id: string;
  full_name: string;
  /** E.164, e.g. +998901234567 */
  phone: string;
  email: string | null;
  role: UserRole;
  is_active: boolean;
  last_login_at: string | null;
  /** When the phone was confirmed with an SMS code; null = not confirmed (sign-in still works). */
  phone_verified_at: string | null;
  created_at: string;
  updated_at: string;
}

/** One change made by staff (admin panel). */
export interface AuditLog {
  id: string;
  actor: { id: string; full_name: string; phone: string } | null;
  actor_role: UserRole;
  /** HTTP method + route, e.g. "PATCH /api/v1/courses/:id". */
  action: string;
  /** Resource, e.g. "courses". */
  entity: string;
  entity_id: string | null;
  /** Request body with secrets removed. */
  changes: unknown;
  status_code: number;
  ip: string | null;
  user_agent: string | null;
  created_at: string;
}
