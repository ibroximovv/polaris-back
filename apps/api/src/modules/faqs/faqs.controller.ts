import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Faq } from '@nestjs-template/types';
import { BEARER_AUTH } from '../../swagger/swagger.setup';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { CreateFaqDto, UpdateFaqDto } from './dto/create-faq.dto';
import { FaqDto } from './dto/faq-response.dto';
import { ReorderFaqsDto } from './dto/reorder-faqs.dto';
import { FaqsService } from './faqs.service';

@ApiTags('faqs')
@Controller()
export class FaqsController {
  constructor(private readonly faqsService: FaqsService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Public: published FAQ in display order' })
  @ApiOkResponse({ type: [FaqDto] })
  findPublished(): Promise<Faq[]> {
    return this.faqsService.list(false);
  }

  @Get('all')
  @Roles('ADMIN')
  @ApiBearerAuth(BEARER_AUTH)
  @ApiOperation({ summary: 'Admin: every FAQ, drafts included' })
  @ApiOkResponse({ type: [FaqDto] })
  findAll(): Promise<Faq[]> {
    return this.faqsService.list(true);
  }

  @Post()
  @Roles('ADMIN')
  @ApiBearerAuth(BEARER_AUTH)
  @ApiOperation({ summary: 'Admin: add a question (goes last without position)' })
  @ApiCreatedResponse({ type: FaqDto })
  create(@Body() dto: CreateFaqDto): Promise<Faq> {
    return this.faqsService.create(dto);
  }

  @Put('order')
  @Roles('ADMIN')
  @ApiBearerAuth(BEARER_AUTH)
  @ApiOperation({ summary: 'Admin: reorder (every id, new order)' })
  @ApiOkResponse({ type: [FaqDto] })
  @ApiBadRequestResponse()
  reorder(@Body() dto: ReorderFaqsDto): Promise<Faq[]> {
    return this.faqsService.reorder(dto.faq_ids);
  }

  @Patch(':id')
  @Roles('ADMIN')
  @ApiBearerAuth(BEARER_AUTH)
  @ApiOperation({ summary: 'Admin: update a question' })
  @ApiOkResponse({ type: FaqDto })
  @ApiNotFoundResponse()
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateFaqDto): Promise<Faq> {
    return this.faqsService.update(id, dto);
  }

  @Delete(':id')
  @Roles('ADMIN')
  @ApiBearerAuth(BEARER_AUTH)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Admin: delete a question' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse()
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.faqsService.remove(id);
  }
}
