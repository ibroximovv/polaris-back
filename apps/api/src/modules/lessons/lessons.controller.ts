import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { LessonDetail, LessonMaterial } from '@nestjs-template/types';
import { BEARER_AUTH } from '../../swagger/swagger.setup';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { CreateLessonDto, UpdateLessonDto } from './dto/create-lesson.dto';
import { ReorderMaterialsDto, UpdateMaterialDto } from './dto/lesson-media.dto';
import { LessonMaterialDto } from './dto/lesson-media-response.dto';
import { LessonDetailDto } from './dto/lesson-response.dto';
import { LessonMediaService } from './lesson-media.service';
import { LessonsService } from './lessons.service';

/**
 * Lessons with their video, images and files. Files are uploaded through POST /uploads first and
 * sent here by upload_id in the create/update body.
 */
@ApiTags('lessons')
@ApiBearerAuth(BEARER_AUTH)
@Controller()
export class LessonsController {
  constructor(
    private readonly lessonsService: LessonsService,
    private readonly mediaService: LessonMediaService,
  ) {}

  @Get(':id')
  @ApiOperation({
    summary: 'Lesson page: video, guide, ordered materials (images, files), test summary',
  })
  @ApiOkResponse({ type: LessonDetailDto })
  @ApiForbiddenResponse({ description: 'Lesson is locked' })
  @ApiNotFoundResponse()
  findOne(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<LessonDetail> {
    return this.lessonsService.findDetail(user, id);
  }

  @Post()
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Admin: create a lesson with its video, images and files (upload ids)',
  })
  @ApiCreatedResponse({ type: LessonDetailDto })
  @ApiBadRequestResponse()
  @ApiConflictResponse({ description: 'An upload is already attached' })
  @ApiUnsupportedMediaTypeResponse({
    description: 'An upload has the wrong type (e.g. a non-video as the video)',
  })
  create(@Body() dto: CreateLessonDto): Promise<LessonDetail> {
    return this.lessonsService.create(dto);
  }

  @Patch(':id')
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Admin: update a lesson; video replaces (null removes), image/file id lists replace the current ones',
  })
  @ApiOkResponse({ type: LessonDetailDto })
  @ApiBadRequestResponse()
  @ApiConflictResponse({ description: 'An upload is already attached' })
  @ApiUnsupportedMediaTypeResponse()
  @ApiNotFoundResponse()
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLessonDto): Promise<LessonDetail> {
    return this.lessonsService.update(id, dto);
  }

  @Delete(':id')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Admin: delete a lesson (and its uploaded files)' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse()
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.lessonsService.remove(id);
  }

  // --- Video (HLS) -------------------------------------------------------------

  @Get(':id/video/hls.m3u8')
  @Header('Content-Type', 'application/vnd.apple.mpegurl')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'HLS playlist of an open lesson (segments are signed links). 404 until hls_status is READY',
  })
  @ApiProduces('application/vnd.apple.mpegurl')
  @ApiNotFoundResponse()
  hlsPlaylist(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<string> {
    return this.lessonsService.hlsPlaylist(user, id);
  }

  @Post(':id/video/hls')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Admin: (re)start HLS transcoding of the uploaded video, e.g. after FAILED',
  })
  @ApiNotFoundResponse()
  retryHls(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.mediaService.retryHls(id);
  }

  // --- Materials (images, files) ---------------------------------------------

  @Get(':id/materials')
  @ApiOperation({
    summary: 'Lesson materials in display order, with signed links',
  })
  @ApiOkResponse({ type: [LessonMaterialDto] })
  @ApiForbiddenResponse({ description: 'Lesson is locked' })
  @ApiNotFoundResponse()
  listMaterials(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<LessonMaterial[]> {
    return this.lessonsService.listMaterials(user, id);
  }

  @Put(':id/materials/order')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: reorder materials (all ids, new order)' })
  @ApiOkResponse({ type: [LessonMaterialDto] })
  @ApiBadRequestResponse()
  @ApiNotFoundResponse()
  reorderMaterials(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReorderMaterialsDto,
  ): Promise<LessonMaterial[]> {
    return this.mediaService.reorderMaterials(id, dto);
  }

  @Patch('materials/:materialId')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: update a material title or type' })
  @ApiOkResponse({ type: LessonMaterialDto })
  @ApiNotFoundResponse()
  updateMaterial(
    @Param('materialId', ParseUUIDPipe) materialId: string,
    @Body() dto: UpdateMaterialDto,
  ): Promise<LessonMaterial> {
    return this.mediaService.updateMaterial(materialId, dto);
  }

  @Delete('materials/:materialId')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Admin: delete a material (and its uploaded file)' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse()
  removeMaterial(@Param('materialId', ParseUUIDPipe) materialId: string): Promise<void> {
    return this.mediaService.removeMaterial(materialId);
  }
}
