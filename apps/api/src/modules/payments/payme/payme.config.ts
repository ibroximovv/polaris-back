import { envs } from '../../../config/envs';

/** Payme settings, injected so tests can use their own values. Filled from `PAYME_*` env. */
export interface PaymeConfig {
  merchantId: string | undefined;
  key: string | undefined;
  accountField: string;
  checkoutUrl: string;
  returnUrl: string | undefined;
  fiscal: {
    ikpuCode: string;
    packageCode: string;
    vatPercent: number;
    units: number | undefined;
  } | null;
}

export const PAYME_CONFIG = Symbol('PAYME_CONFIG');

export function paymeConfigFromEnvs(): PaymeConfig {
  return {
    merchantId: envs.PAYME_MERCHANT_ID,
    key: envs.PAYME_KEY,
    accountField: envs.PAYME_ACCOUNT_FIELD,
    checkoutUrl: envs.PAYME_CHECKOUT_URL,
    returnUrl: envs.PAYME_RETURN_URL,
    fiscal:
      envs.PAYME_IKPU_CODE && envs.PAYME_PACKAGE_CODE
        ? {
            ikpuCode: envs.PAYME_IKPU_CODE,
            packageCode: envs.PAYME_PACKAGE_CODE,
            vatPercent: envs.PAYME_VAT_PERCENT,
            units: envs.PAYME_UNITS,
          }
        : null,
  };
}
