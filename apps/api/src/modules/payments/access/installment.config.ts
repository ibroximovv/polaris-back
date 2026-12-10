import { envs } from '../../../config/envs';

/** Installment rules (BE-12, BE-13), injected so tests can use their own values. */
export interface InstallmentConfig {
  /** Days after the due date before an unpaid installment closes the course. */
  graceDays: number;
  /** Close the course while an installment is overdue. */
  lockOverdue: boolean;
  /** "Due soon" reminder this many days before the due date. */
  remindDays: number;
}

export const INSTALLMENT_CONFIG = Symbol('INSTALLMENT_CONFIG');

export function installmentConfigFromEnvs(): InstallmentConfig {
  return {
    graceDays: envs.INSTALLMENT_GRACE_DAYS,
    lockOverdue: envs.INSTALLMENT_LOCK_OVERDUE,
    remindDays: envs.INSTALLMENT_REMIND_DAYS,
  };
}
