import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { MAX_INSTALLMENT_MONTHS, MIN_INSTALLMENT_MONTHS } from '../../payments/installments.utils';

/** Lowercase latin letters, digits and single dashes: "gid-tayyorlash". */
export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class CreateCourseDto {
  @ApiProperty({ example: 'Gid tayyorlash kursi' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'gid-tayyorlash',
    description: 'Unique URL name',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() || null : value))
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(SLUG_REGEX, {
    message: 'slug may contain lowercase latin letters, digits and dashes only',
  })
  slug?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: "Professional gid bo'ling: 8 modul, amaliy vazifalar",
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  subtitle?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @ApiPropertyOptional({
    type: [String],
    description: '"What you will learn" bullet points, in display order',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(500, { each: true })
  learning_outcomes?: string[];

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'https://cdn.example.com/cover.jpg',
  })
  @IsOptional()
  @IsUrl()
  cover_url?: string | null;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'Cover image uploaded through POST /uploads (replaces cover_url). On update: a new id replaces the cover, null removes it',
  })
  @IsOptional()
  @IsUUID()
  cover_upload_id?: string | null;

  @ApiPropertyOptional({
    default: 0,
    minimum: 0,
    example: 1500000,
    description: "Price in UZS (so'm), up to 2 decimals; 0 = free",
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(9_999_999_999.99)
  price?: number;

  @ApiPropertyOptional({
    default: 70,
    minimum: 0,
    maximum: 100,
    description: 'Share of tests in the final score, percent',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  test_weight?: number;

  @ApiPropertyOptional({
    default: 60,
    minimum: 0,
    maximum: 100,
    description: 'Final score needed for a certificate',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  certificate_min_score?: number;

  @ApiPropertyOptional({
    type: [Number],
    default: [],
    example: [3, 6],
    description: `Month counts the price may be split into (${MIN_INSTALLMENT_MONTHS}-${MAX_INSTALLMENT_MONTHS}); empty = full payment only`,
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(MIN_INSTALLMENT_MONTHS, { each: true })
  @Max(MAX_INSTALLMENT_MONTHS, { each: true })
  installment_months?: number[];

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  is_published?: boolean;
}
