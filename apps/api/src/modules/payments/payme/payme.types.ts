/** Payme expects every error message in three languages. */
export interface PaymeLocalizedMessage {
  ru: string;
  uz: string;
  en: string;
}

/** `account` object; the field name is configured for the cash register. */
export type PaymeAccount = Record<string, unknown>;

/** Raw JSON-RPC request. Nothing in it is trusted: `PaymeService` checks every field. */
export interface PaymeRequest {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: {
    id?: unknown;
    time?: unknown;
    amount?: unknown;
    reason?: unknown;
    account?: PaymeAccount;
    from?: unknown;
    to?: unknown;
  };
}

export const JSONRPC_VERSION = '2.0';

export interface PaymeSuccessResponse {
  jsonrpc: typeof JSONRPC_VERSION;
  id: number | string | null;
  result: unknown;
}

export interface PaymeErrorResponse {
  jsonrpc: typeof JSONRPC_VERSION;
  id: number | string | null;
  error: { code: number; message: PaymeLocalizedMessage; data?: string };
}

export type PaymeResponse = PaymeSuccessResponse | PaymeErrorResponse;

/** One transaction in the GetStatement result. */
export interface PaymeStatementTransaction {
  id: string;
  time: number;
  amount: number;
  account: Record<string, string>;
  create_time: number;
  perform_time: number;
  cancel_time: number;
  transaction: string;
  state: number;
  reason: number | null;
}
