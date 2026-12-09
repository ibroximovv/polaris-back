import { Body, Controller, HttpCode, HttpStatus, Logger, Post } from '@nestjs/common';
import { ApiExcludeEndpoint } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../auth/decorators/public.decorator';
import { CLICK_ERROR_NOTES, ClickErrorCode, type ClickRequest, type ClickResponse } from './click.constants';
import { ClickService } from './click.service';

/**
 * Endpoints Click's server calls (Shop API, form-urlencoded). URLs for the Click cabinet:
 * `https://<api-host>/api/v1/payments/click/prepare` and `.../click/complete`.
 *
 * - No JWT: every request is signed (`sign_string`, md5 with the secret key).
 * - No rate limit: Click retries.
 * - Always HTTP 200; errors travel in `error` / `error_note`.
 */
@Controller('click')
export class ClickController {
  private readonly logger = new Logger(ClickController.name);

  constructor(private readonly clickService: ClickService) {}

  @Public()
  @SkipThrottle()
  @Post('prepare')
  @HttpCode(HttpStatus.OK)
  @ApiExcludeEndpoint()
  prepare(@Body() body: ClickRequest): Promise<ClickResponse> {
    return this.safely(body, () => this.clickService.prepare(body ?? {}));
  }

  @Public()
  @SkipThrottle()
  @Post('complete')
  @HttpCode(HttpStatus.OK)
  @ApiExcludeEndpoint()
  complete(@Body() body: ClickRequest): Promise<ClickResponse> {
    return this.safely(body, () => this.clickService.complete(body ?? {}));
  }

  /** An unexpected failure still answers in Click's format (and Click retries or cancels). */
  private async safely(body: ClickRequest | undefined, run: () => Promise<ClickResponse>): Promise<ClickResponse> {
    try {
      return await run();
    } catch (error) {
      this.logger.error('Click request failed', error instanceof Error ? error.stack : String(error));
      return {
        click_trans_id: /^\d+$/.test(body?.click_trans_id ?? '') ? Number(body?.click_trans_id) : null,
        merchant_trans_id: body?.merchant_trans_id ?? null,
        error: ClickErrorCode.FAILED_TO_UPDATE,
        error_note: CLICK_ERROR_NOTES[ClickErrorCode.FAILED_TO_UPDATE],
      };
    }
  }
}
