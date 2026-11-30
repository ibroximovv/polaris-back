import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsNotIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { SLUG_REGEX } from '../../courses/dto/create-course.dto';

/** Taken by fixed routes of this module. */
export const RESERVED_PAGE_SLUGS = ['all', 'admin'];

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

export class CreatePageDto {
  @ApiProperty({ example: 'contacts', description: 'URL name: lowercase latin letters, digits, dashes' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsString()
  @MaxLength(100)
  @Matches(SLUG_REGEX, { message: 'slug may contain lowercase latin letters, digits and dashes only' })
  @IsNotIn(RESERVED_PAGE_SLUGS, { message: `slug must not be one of: ${RESERVED_PAGE_SLUGS.join(', ')}` })
  slug!: string;

  @ApiProperty({ example: 'Aloqa' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ description: 'Markdown', default: '' })
  @IsOptional()
  @IsString()
  @MaxLength(100000)
  content?: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'SEO <title>; defaults to title on the site' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  meta_title?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'SEO meta description' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  meta_description?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  is_published?: boolean;
}

export class UpdatePageDto extends PartialType(CreatePageDto) {}
