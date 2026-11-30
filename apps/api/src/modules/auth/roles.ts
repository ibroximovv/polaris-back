import type { UserRole } from '@nestjs-template/types';

/** Staff = anyone working in the admin panel. */
export function isStaff(role: UserRole): boolean {
  return role === 'ADMIN' || role === 'SUPER_ADMIN';
}

/** SUPER_ADMIN passes every role check; otherwise the role must be listed. */
export function hasAnyRole(role: UserRole, required: readonly UserRole[]): boolean {
  return role === 'SUPER_ADMIN' || required.includes(role);
}
