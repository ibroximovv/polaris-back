import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Page, PageSummary } from '@nestjs-template/types';
import { BEARER_AUTH } from '../../swagger/swagger.setup';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { CreatePageDto, UpdatePageDto } from './dto/create-page.dto';
import { PageDto, PageSummaryDto } from './dto/page-response.dto';
import { PagesService } from './pages.service';

@ApiTags('pages')
@Controller()
export class PagesController {
  constructor(private readonly pagesService: PagesService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Public: published pages without content (menu, sitemap)' })
  @ApiOkResponse({ type: [PageSummaryDto] })
  findPublished(): Promise<PageSummary[]> {
    return this.pagesService.list(false);
  }

  // Fixed paths come before `:slug`; their names are reserved slugs (RESERVED_PAGE_SLUGS).
  @Get('all')
  @Roles('ADMIN')
  @ApiBearerAuth(BEARER_AUTH)
  @ApiOperation({ summary: 'Admin: every page, drafts included (without content)' })
  @ApiOkResponse({ type: [PageSummaryDto] })
  findAll(): Promise<PageSummary[]> {
    return this.pagesService.list(true);
  }

  @Get('admin/:id')
  @Roles('ADMIN')
  @ApiBearerAuth(BEARER_AUTH)
  @ApiOperation({ summary: 'Admin: a page by id with content, drafts included' })
  @ApiOkResponse({ type: PageDto })
  @ApiNotFoundResponse()
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<Page> {
    return this.pagesService.findOne(id);
  }

  @Public()
  @Get(':slug')
  @ApiOperation({ summary: 'Public: a published page by slug (e.g. contacts, certificate)' })
  @ApiOkResponse({ type: PageDto })
  @ApiNotFoundResponse()
  findBySlug(@Param('slug') slug: string): Promise<Page> {
    return this.pagesService.findPublishedBySlug(slug);
  }

  @Post()
  @Roles('ADMIN')
  @ApiBearerAuth(BEARER_AUTH)
  @ApiOperation({ summary: 'Admin: create a page' })
  @ApiCreatedResponse({ type: PageDto })
  @ApiConflictResponse({ description: 'Slug is taken' })
  create(@Body() dto: CreatePageDto): Promise<Page> {
    return this.pagesService.create(dto);
  }

  @Patch(':id')
  @Roles('ADMIN')
  @ApiBearerAuth(BEARER_AUTH)
  @ApiOperation({ summary: 'Admin: update a page' })
  @ApiOkResponse({ type: PageDto })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'Slug is taken' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePageDto): Promise<Page> {
    return this.pagesService.update(id, dto);
  }

  @Delete(':id')
  @Roles('ADMIN')
  @ApiBearerAuth(BEARER_AUTH)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Admin: delete a page' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse()
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.pagesService.remove(id);
  }
}
