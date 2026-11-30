import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { MultipartUpload, Upload, UploadedPart, UploadPartUrl } from '@nestjs-template/types';
import { BEARER_AUTH } from '../../swagger/swagger.setup';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CreatePresignedUploadDto } from './dto/create-presigned-upload.dto';
import {
  CompleteMultipartDto,
  MultipartUploadDto,
  PartNumbersDto,
  UploadedPartDto,
  UploadPartUrlDto,
} from './dto/multipart-upload.dto';
import { UploadDto } from './dto/upload-response.dto';
import { UploadsService } from './uploads.service';

/**
 * Resumable uploads (BE-25) for every signed-in user: staff for course media, students for their
 * assignment videos (video only, SUBMISSION_MAX_FILE_SIZE_MB). Users only see their own uploads.
 */
@ApiTags('uploads')
@ApiBearerAuth(BEARER_AUTH)
@Controller('multipart')
export class UploadsMultipartController {
  constructor(private readonly uploadsService: UploadsService) {}

  @Post()
  @ApiOperation({ summary: 'Resumable upload, step 1: reserve the upload, get part_size and part_count' })
  @ApiCreatedResponse({ type: MultipartUploadDto })
  @ApiPayloadTooLargeResponse()
  @ApiUnsupportedMediaTypeResponse()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePresignedUploadDto): Promise<MultipartUpload> {
    return this.uploadsService.createMultipart(user, dto);
  }

  @Post(':id/parts')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Step 2: signed PUT links for parts; PUT each chunk and keep the ETag response header' })
  @ApiOkResponse({ type: [UploadPartUrlDto] })
  @ApiNotFoundResponse()
  signParts(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PartNumbersDto,
  ): Promise<UploadPartUrl[]> {
    return this.uploadsService.signParts(user, id, dto.part_numbers);
  }

  @Get(':id/parts')
  @ApiOperation({ summary: 'Parts already stored, to resume after a broken connection' })
  @ApiOkResponse({ type: [UploadedPartDto] })
  @ApiNotFoundResponse()
  listParts(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<UploadedPart[]> {
    return this.uploadsService.listParts(user, id);
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Step 3: join the parts; the upload becomes READY' })
  @ApiOkResponse({ type: UploadDto })
  @ApiBadRequestResponse()
  complete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteMultipartDto,
  ): Promise<Upload> {
    return this.uploadsService.completeMultipart(user, id, dto.parts);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Cancel an unfinished upload' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse()
  abort(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.uploadsService.abortMultipart(user, id);
  }
}
