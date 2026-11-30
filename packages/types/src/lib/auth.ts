import type { User } from './users';

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  token_type: 'Bearer';
  /** Access token lifetime in seconds. */
  expires_in: number;
  /** Refresh token lifetime in seconds. */
  refresh_expires_in: number;
}

/** Returned by register and login: the signed-in user plus a fresh token pair. */
export interface AuthResponse {
  user: User;
  tokens: AuthTokens;
}

/** What a one-time code is for. */
export type OtpPurpose = 'VERIFY_PHONE' | 'RESET_PASSWORD';

/** Returned when an SMS code was requested. */
export interface OtpSentResponse {
  /** Seconds until the code expires. */
  expires_in: number;
  /** Seconds until another code may be requested. */
  resend_in: number;
  /** Only when SMS_PROVIDER=log outside production: the code itself, for testing without SMS. */
  debug_code?: string;
}
