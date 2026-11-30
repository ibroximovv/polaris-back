import { ApiProperty } from '@nestjs/swagger';
import type { MultipartUpload, UploadedPart, UploadPartUrl } from '@nestjs-template/types';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { UploadDto } from './upload-response.dto';

/** S3 allows at most 10 000 parts. */
export const MAX_PARTS = 10_000;

export class PartNumbersDto {
  @ApiProperty({ type: [Number], example: [1, 2, 3], description: 'Part numbers to sign (1-based), up to 100 per call' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(MAX_PARTS, { each: true })
  part_numbers!: number[];
}

export class CompletedPartDto {
  @ApiProperty() @IsInt() @Min(1) @Max(MAX_PARTS) part_number!: number;
  @ApiProperty({ description: 'ETag header of the part PUT response' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  etag!: string;
}

export class CompleteMultipartDto {
  @ApiProperty({ type: [CompletedPartDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_PARTS)
  @ValidateNested({ each: true })
  @Type(() => CompletedPartDto)
  parts!: CompletedPartDto[];
}

export class MultipartUploadDto implements MultipartUpload {
  @ApiProperty({ type: UploadDto }) upload!: UploadDto;
  @ApiProperty({ description: 'Bytes per part (the last one may be smaller)' }) part_size!: number;
  @ApiProperty() part_count!: number;
}

export class UploadPartUrlDto implements UploadPartUrl {
  @ApiProperty() part_number!: number;
  @ApiProperty() url!: string;
  @ApiProperty({ format: 'date-time' }) expires_at!: string;
}

export class UploadedPartDto implements UploadedPart {
  @ApiProperty() part_number!: number;
  @ApiProperty() etag!: string;
  @ApiProperty() size!: number;
}
