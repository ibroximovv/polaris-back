import { Body, Controller, Headers, HttpCode, HttpStatus, Logger, Post } from '@nestjs/common';
import { ApiExcludeEndpoint } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../auth/decorators/public.decorator';
import { PaymeError } from './payme.error';
import { PaymeService } from './payme.service';
import { JSONRPC_VERSION, type PaymeRequest, type PaymeResponse } from './payme.types';

/**
 * The single endpoint Payme's server calls (Merchant API, JSON-RPC 2.0).
 * URL for the Payme cabinet: `https://<api-host>/api/v1/payments/payme`.
 *
 * - No JWT: Payme authenticates with `Authorization: Basic base64("Paycom:<key>")`.
 * - No rate limit: Payme retries and reconciles in bursts.
 * - Always HTTP 200; errors travel in the `error` object of the body.
 */
@Controller('payme')
export class PaymeController {
  private readonly logger = new Logger(PaymeController.name);

  constructor(private readonly paymeService: PaymeService) {}

  @Public()
  @SkipThrottle()
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiExcludeEndpoint()
  async handle(@Body() body: PaymeRequest, @Headers('authorization') authorization?: string): Promise<PaymeResponse> {
    const id = body?.id ?? null;
    try {
      this.paymeService.authorize(authorization);
      const result = await this.paymeService.handle(body ?? {});
      return { jsonrpc: JSONRPC_VERSION, id, result };
    } catch (error) {
      const paymeError = error instanceof PaymeError ? error : PaymeError.internal();
      if (error instanceof PaymeError) {
        this.logger.warn(`Payme ${body?.method ?? '-'} refused: ${error.code} ${error.message}${error.data ? ` (${error.data})` : ''}`);
      } else {
        this.logger.error(`Payme ${body?.method ?? '-'} failed`, error instanceof Error ? error.stack : String(error));
      }
      return {
        jsonrpc: JSONRPC_VERSION,
        id,
        error: {
          code: paymeError.code,
          message: paymeError.localizedMessage,
          ...(paymeError.data ? { data: paymeError.data } : {}),
        },
      };
    }
  }
}
