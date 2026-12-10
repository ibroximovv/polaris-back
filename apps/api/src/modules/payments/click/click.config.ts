import { envs } from '../../../config/envs';

/** Click settings, injected so tests can use their own values. Filled from `CLICK_*` env. */
export interface ClickConfig {
  serviceId: string | undefined;
  merchantId: string | undefined;
  secretKey: string | undefined;
  merchantUserId: string | undefined;
  checkoutUrl: string;
  returnUrl: string | undefined;
}

export const CLICK_CONFIG = Symbol('CLICK_CONFIG');

export function clickConfigFromEnvs(): ClickConfig {
  return {
    serviceId: envs.CLICK_SERVICE_ID,
    merchantId: envs.CLICK_MERCHANT_ID,
    secretKey: envs.CLICK_SECRET_KEY,
    merchantUserId: envs.CLICK_MERCHANT_USER_ID,
    checkoutUrl: envs.CLICK_CHECKOUT_URL,
    returnUrl: envs.CLICK_RETURN_URL ?? envs.PAYME_RETURN_URL,
  };
}

/** Click links can be built and callbacks verified. */
export function isClickConfigured(config: ClickConfig): boolean {
  return Boolean(config.serviceId && config.merchantId && config.secretKey);
}
