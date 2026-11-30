import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Page, PageSummary } from '@nestjs-template/types';

export class PageSummaryDto implements PageSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'contacts' }) slug!: string;
  @ApiProperty() title!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) meta_title!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) meta_description!: string | null;
  @ApiProperty() is_published!: boolean;
  @ApiProperty({ format: 'date-time' }) updated_at!: string;
}

export class PageDto extends PageSummaryDto implements Page {
  @ApiProperty({ description: 'Markdown' }) content!: string;
  @ApiProperty({ format: 'date-time' }) created_at!: string;
}
